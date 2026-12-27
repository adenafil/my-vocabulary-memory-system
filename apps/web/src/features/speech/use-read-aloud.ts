import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { getStoredReadAloudRate, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice, setStoredReadAloudRate, type ReadAloudRate } from "./speech";
import { splitPassageForSpeechChunks, type SpeechChunk } from "./passage-speech";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";

/** Error codes the browser reports for our own cancel() calls — not real failures. */
const SILENT_ERROR_CODES = new Set(["canceled", "cancelled", "interrupted"]);

/**
 * Some engines silently drop a speak() issued in the same tick as cancel(),
 * so interrupting another voice waits a beat for the cancel to flush first.
 */
const RESTART_DELAY_MS = 50;

/** Rough timing used when an engine never emits word boundary events. */
const FALLBACK_BASE_WORD_MS = 70;
const FALLBACK_CHAR_MS = 65;

export type ReadAloudStatus = "idle" | "playing" | "paused";
export type ReadAloudRange = { start: number; end: number };

type SpeechWord = { start: number; end: number; text: string };

type FallbackState = {
  generation: number;
  chunk: SpeechChunk;
  words: SpeechWord[];
  wordIndex: number;
  timer: number | null;
  wordEndsAt: number;
  pausedRemainingMs: number | null;
};

function splitChunkWords(text: string): SpeechWord[] {
  const words: SpeechWord[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    words.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return words;
}

function estimateWordDurationMs(word: string, rate: ReadAloudRate): number {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, "");
  const pause = /[.!?…]["'”’)\]]*$/.test(word) ? 220 : /[,;:—–]["'”’)\]]*$/.test(word) ? 100 : 0;
  const duration = (FALLBACK_BASE_WORD_MS + Math.max(letters.length, 1) * FALLBACK_CHAR_MS + pause) / rate;
  return Math.max(80, duration);
}

function wordRangeFromBoundary(text: string, charIndex: number): { start: number; end: number } | null {
  if (!Number.isFinite(charIndex)) return null;
  let cursor = Math.max(0, Math.min(text.length - 1, Math.floor(charIndex)));
  if (cursor >= text.length) return null;
  if (/\s/.test(text[cursor]!)) {
    while (cursor < text.length && /\s/.test(text[cursor]!)) cursor += 1;
    if (cursor >= text.length) return null;
  }
  let start = cursor;
  while (start > 0 && !/\s/.test(text[start - 1]!)) start -= 1;
  let end = cursor;
  while (end < text.length && !/\s/.test(text[end]!)) end += 1;
  return end > start ? { start, end } : null;
}

function mapChunkRange(chunk: SpeechChunk, start: number, end: number): ReadAloudRange | null {
  let first = Number.POSITIVE_INFINITY;
  let last = -1;
  const limit = Math.min(end, chunk.offsets.length);
  for (let index = Math.max(0, start); index < limit; index += 1) {
    const offset = chunk.offsets[index];
    if (offset === undefined || offset < 0) continue;
    if (offset < first) first = offset;
    if (offset + 1 > last) last = offset + 1;
  }
  return last > first ? { start: first, end: last } : null;
}

/**
 * Reads a text capture aloud in English, one short chunk at a time so long
 * passages aren't cut off. Playback can be paused, resumed, stopped, and
 * restarted at a different speed; the speed is remembered across sessions.
 * Word boundary events drive the spoken-word highlight, with estimated
 * timing as a fallback for engines that omit them.
 */
export function useReadAloud(text: string) {
  const supported = isSpeechSupported();
  const readerId = useId();
  const activeReaderId = useSyncExternalStore(subscribeToReadAloud, getActiveReaderId, () => null);
  const ownsQueue = activeReaderId === readerId;
  const chunks = useMemo(() => splitPassageForSpeechChunks(text), [text]);
  const [status, setStatus] = useState<ReadAloudStatus>("idle");
  const [spokenRange, setSpokenRange] = useState<ReadAloudRange | null>(null);
  const [rate, setRate] = useState<ReadAloudRate>(() => getStoredReadAloudRate());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    supported ? window.speechSynthesis.getVoices() : [],
  );

  const rateRef = useRef(rate);
  const voicesRef = useRef(voices);
  /** Incremented whenever playback restarts or stops so stale events are ignored. */
  const generationRef = useRef(0);
  const chunkIndexRef = useRef(0);
  /** True only while this hook owns the engine's current queue. */
  const activeRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  /** A paused passage whose speed changed must restart rather than resume. */
  const restartOnResumeRef = useRef(false);
  const fallbackRef = useRef<FallbackState | null>(null);

  const scheduleFallbackTick = useCallback((state: FallbackState, delay: number) => {
    state.timer = window.setTimeout(() => {
      if (fallbackRef.current !== state) return;
      state.timer = null;
      if (state.generation !== generationRef.current) return;
      const nextIndex = state.wordIndex + 1;
      if (nextIndex >= state.words.length) return;
      state.wordIndex = nextIndex;
      const word = state.words[nextIndex]!;
      const range = mapChunkRange(state.chunk, word.start, word.end);
      if (range) setSpokenRange(range);
      const duration = estimateWordDurationMs(word.text, rateRef.current);
      state.wordEndsAt = performance.now() + duration;
      scheduleFallbackTick(state, duration);
    }, Math.max(1, delay));
  }, []);

  const clearFallback = useCallback(() => {
    const state = fallbackRef.current;
    if (state && state.timer !== null) window.clearTimeout(state.timer);
    fallbackRef.current = null;
  }, []);

  const startFallback = useCallback((chunk: SpeechChunk, generation: number) => {
    const previous = fallbackRef.current;
    if (previous && previous.timer !== null) window.clearTimeout(previous.timer);
    const words = splitChunkWords(chunk.text);
    if (words.length === 0) {
      fallbackRef.current = null;
      return;
    }
    const firstWord = words[0]!;
    const state: FallbackState = {
      generation,
      chunk,
      words,
      wordIndex: 0,
      timer: null,
      wordEndsAt: 0,
      pausedRemainingMs: null,
    };
    fallbackRef.current = state;
    setSpokenRange(mapChunkRange(chunk, firstWord.start, firstWord.end));
    const duration = estimateWordDurationMs(firstWord.text, rateRef.current);
    state.wordEndsAt = performance.now() + duration;
    scheduleFallbackTick(state, duration);
  }, [scheduleFallbackTick]);

  const pauseFallback = useCallback(() => {
    const state = fallbackRef.current;
    if (!state || state.timer === null) return;
    window.clearTimeout(state.timer);
    state.timer = null;
    state.pausedRemainingMs = Math.max(0, state.wordEndsAt - performance.now());
  }, []);

  const resumeFallback = useCallback(() => {
    const state = fallbackRef.current;
    if (!state || state.timer !== null || state.pausedRemainingMs === null) return;
    if (state.generation !== generationRef.current) return;
    const delay = Math.max(1, state.pausedRemainingMs);
    state.pausedRemainingMs = null;
    state.wordEndsAt = performance.now() + delay;
    scheduleFallbackTick(state, delay);
  }, [scheduleFallbackTick]);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    // getVoices() is often empty at first paint and fills in behind voiceschanged.
    const refreshVoices = () => setVoices(synth.getVoices());
    refreshVoices();
    synth.addEventListener("voiceschanged", refreshVoices);
    return () => synth.removeEventListener("voiceschanged", refreshVoices);
  }, [supported]);

  useEffect(() => {
    voicesRef.current = voices;
  }, [voices]);

  // Another control claimed the single speech queue. Drop this control back to
  // idle without cancelling the new reader's audio; some engines never report
  // the interruption, so ownership is the reliable signal.
  useEffect(() => {
    if (ownsQueue || status === "idle") return;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    restartOnResumeRef.current = false;
    activeRef.current = false;
    generationRef.current += 1;
    clearFallback();
    setSpokenRange(null);
    setStatus("idle");
  }, [clearFallback, ownsQueue, status]);

  // A different capture or a saved edit is a different passage; never keep
  // reading text that is no longer on screen.
  useEffect(() => {
    if (!activeRef.current) return;
    generationRef.current += 1;
    activeRef.current = false;
    restartOnResumeRef.current = false;
    clearFallback();
    setSpokenRange(null);
    if (supported) window.speechSynthesis.cancel();
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [clearFallback, text, supported, readerId]);

  useEffect(() => {
    return () => {
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
      clearFallback();
      releaseReadAloud(readerId);
      if (!supported || !activeRef.current) return;
      generationRef.current += 1;
      activeRef.current = false;
      // Navigating away mid-sentence shouldn't leave audio playing with no
      // visible control to stop it.
      window.speechSynthesis.cancel();
    };
  }, [clearFallback, supported, readerId]);

  const enqueue = useCallback((remaining: SpeechChunk[], baseIndex: number, generation: number) => {
    if (generation !== generationRef.current) return;
    const synth = window.speechSynthesis;
    const voice = pickEnglishVoice(voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices(), getStoredVoiceURI());
    remaining.forEach((chunk, offset) => {
      const index = baseIndex + offset;
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.lang = "en-US";
      utterance.rate = rateRef.current;
      utterance.pitch = 1;
      if (voice) utterance.voice = voice;
      utterance.onstart = () => {
        if (generation !== generationRef.current) return;
        chunkIndexRef.current = index;
        setStatus("playing");
        startFallback(chunk, generation);
      };
      utterance.onboundary = event => {
        if (generation !== generationRef.current) return;
        const name = event.name?.toLowerCase();
        if (name && name !== "word") return;
        const localRange = wordRangeFromBoundary(chunk.text, event.charIndex);
        if (!localRange) return;
        const range = mapChunkRange(chunk, localRange.start, localRange.end);
        if (!range) return;
        clearFallback();
        setSpokenRange(range);
      };
      utterance.onend = () => {
        if (generation !== generationRef.current) return;
        clearFallback();
        if (offset === remaining.length - 1) {
          activeRef.current = false;
          releaseReadAloud(readerId);
          setSpokenRange(null);
          setStatus("idle");
        }
      };
      utterance.onerror = event => {
        if (generation !== generationRef.current) return;
        clearFallback();
        activeRef.current = false;
        releaseReadAloud(readerId);
        setSpokenRange(null);
        setStatus("idle");
        // A silent error means another control cancelled us, so its queue is
        // already gone — cancelling again could cut off that control's new
        // pronunciation. Only a real failure needs its remainder cleared.
        if (SILENT_ERROR_CODES.has(event.error)) return;
        generationRef.current += 1;
        synth.cancel();
        toast.error("Couldn't read this text on this device.");
      };
      synth.speak(utterance);
    });
  }, [clearFallback, readerId, startFallback]);

  const begin = useCallback((fromIndex: number) => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const remaining = chunks.slice(fromIndex);
    if (remaining.length === 0) {
      clearFallback();
      setSpokenRange(null);
      setStatus("idle");
      return;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    clearFallback();
    setSpokenRange(null);
    const wasActive = synth.speaking || synth.pending;
    // Claim the single speech queue first so a paused control from another card
    // resets even when cancel() reports nothing.
    claimReadAloud(readerId);
    // Bump the generation before cancelling so the replacing queue's cancel
    // events are ignored rather than mistaken for a failure.
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    if (wasActive) synth.cancel();
    activeRef.current = true;
    chunkIndexRef.current = fromIndex;
    setStatus("playing");
    const start = () => {
      restartTimerRef.current = null;
      enqueue(remaining, fromIndex, generation);
    };
    if (wasActive) restartTimerRef.current = window.setTimeout(start, RESTART_DELAY_MS);
    else start();
  }, [chunks, clearFallback, enqueue, readerId, supported]);

  const play = useCallback(() => {
    if (!supported || chunks.length === 0) return;
    restartOnResumeRef.current = false;
    begin(0);
  }, [begin, chunks.length, supported]);

  const pause = useCallback(() => {
    if (!supported || status !== "playing") return;
    restartOnResumeRef.current = false;
    pauseFallback();
    window.speechSynthesis.pause();
    setStatus("paused");
  }, [pauseFallback, status, supported]);

  const resume = useCallback(() => {
    if (!supported || status !== "paused") return;
    if (restartOnResumeRef.current) {
      restartOnResumeRef.current = false;
      begin(chunkIndexRef.current);
      return;
    }
    window.speechSynthesis.resume();
    resumeFallback();
    setStatus("playing");
  }, [begin, resumeFallback, status, supported]);

  const stop = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const wasActive = activeRef.current;
    restartOnResumeRef.current = false;
    activeRef.current = false;
    generationRef.current += 1;
    clearFallback();
    setSpokenRange(null);
    // Never cancel a queue another reader now owns.
    if (supported && wasActive) window.speechSynthesis.cancel();
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [clearFallback, readerId, supported]);

  const changeRate = useCallback((next: ReadAloudRate) => {
    if (next === rateRef.current) return;
    rateRef.current = next;
    setRate(next);
    setStoredReadAloudRate(next);
    if (status === "playing") {
      // Resume from the sentence that is playing rather than starting over.
      begin(chunkIndexRef.current);
    } else if (status === "paused") {
      // The paused queue was built with the old rate; rebuild it on resume.
      restartOnResumeRef.current = true;
    }
  }, [begin, status]);

  return {
    supported,
    hasText: text.trim().length > 0,
    status,
    rate,
    spokenRange,
    play,
    pause,
    resume,
    stop,
    changeRate,
  };
}

export type ReadAloudController = ReturnType<typeof useReadAloud>;

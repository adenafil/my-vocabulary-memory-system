import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { getStoredReadAloudRate, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice, setStoredReadAloudRate, type ReadAloudRate } from "./speech";
import { splitPassageForSpeech } from "./passage-speech";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";

/** Error codes the browser reports for our own cancel() calls — not real failures. */
const SILENT_ERROR_CODES = new Set(["canceled", "cancelled", "interrupted"]);

/**
 * Some engines silently drop a speak() issued in the same tick as cancel(),
 * so interrupting another voice waits a beat for the cancel to flush first.
 */
const RESTART_DELAY_MS = 50;

export type ReadAloudStatus = "idle" | "playing" | "paused";

/**
 * Reads a text capture aloud in English, one short chunk at a time so long
 * passages aren't cut off. Playback can be paused, resumed, stopped, and
 * restarted at a different speed; the speed is remembered across sessions.
 */
export function useReadAloud(text: string) {
  const supported = isSpeechSupported();
  const readerId = useId();
  const activeReaderId = useSyncExternalStore(subscribeToReadAloud, getActiveReaderId, () => null);
  const ownsQueue = activeReaderId === readerId;
  const chunks = useMemo(() => splitPassageForSpeech(text), [text]);
  const [status, setStatus] = useState<ReadAloudStatus>("idle");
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
    setStatus("idle");
  }, [ownsQueue, status]);

  // A different capture or a saved edit is a different passage; never keep
  // reading text that is no longer on screen.
  useEffect(() => {
    if (!activeRef.current) return;
    generationRef.current += 1;
    activeRef.current = false;
    restartOnResumeRef.current = false;
    if (supported) window.speechSynthesis.cancel();
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [text, supported, readerId]);

  useEffect(() => {
    return () => {
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
      releaseReadAloud(readerId);
      if (!supported || !activeRef.current) return;
      generationRef.current += 1;
      activeRef.current = false;
      // Navigating away mid-sentence shouldn't leave audio playing with no
      // visible control to stop it.
      window.speechSynthesis.cancel();
    };
  }, [supported, readerId]);

  const enqueue = useCallback((remaining: string[], baseIndex: number, generation: number) => {
    if (generation !== generationRef.current) return;
    const synth = window.speechSynthesis;
    const voice = pickEnglishVoice(voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices(), getStoredVoiceURI());
    remaining.forEach((chunk, offset) => {
      const index = baseIndex + offset;
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = "en-US";
      utterance.rate = rateRef.current;
      utterance.pitch = 1;
      if (voice) utterance.voice = voice;
      utterance.onstart = () => {
        if (generation !== generationRef.current) return;
        chunkIndexRef.current = index;
        setStatus("playing");
      };
      utterance.onend = () => {
        if (generation !== generationRef.current) return;
        if (offset === remaining.length - 1) {
          activeRef.current = false;
          releaseReadAloud(readerId);
          setStatus("idle");
        }
      };
      utterance.onerror = event => {
        if (generation !== generationRef.current) return;
        activeRef.current = false;
        releaseReadAloud(readerId);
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
  }, [readerId]);

  const begin = useCallback((fromIndex: number) => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const remaining = chunks.slice(fromIndex);
    if (remaining.length === 0) {
      setStatus("idle");
      return;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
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
  }, [chunks, enqueue, readerId, supported]);

  const play = useCallback(() => {
    if (!supported || chunks.length === 0) return;
    restartOnResumeRef.current = false;
    begin(0);
  }, [begin, chunks.length, supported]);

  const pause = useCallback(() => {
    if (!supported || status !== "playing") return;
    restartOnResumeRef.current = false;
    window.speechSynthesis.pause();
    setStatus("paused");
  }, [status, supported]);

  const resume = useCallback(() => {
    if (!supported || status !== "paused") return;
    if (restartOnResumeRef.current) {
      restartOnResumeRef.current = false;
      begin(chunkIndexRef.current);
      return;
    }
    window.speechSynthesis.resume();
    setStatus("playing");
  }, [begin, status, supported]);

  const stop = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const wasActive = activeRef.current;
    restartOnResumeRef.current = false;
    activeRef.current = false;
    generationRef.current += 1;
    // Never cancel a queue another reader now owns.
    if (supported && wasActive) window.speechSynthesis.cancel();
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [readerId, supported]);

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

  return { supported, status, rate, play, pause, resume, stop, changeRate };
}

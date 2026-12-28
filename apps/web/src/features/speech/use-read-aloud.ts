import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cancelSpeech, getStoredReadAloudRate, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice, setStoredReadAloudRate, type ReadAloudRate } from "./speech";
import { splitPassageForSpeechChunks, type SpeechChunk } from "./passage-speech";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";
import { isSilentSpeechError, startSpeechRun, type SpeechRun } from "./speech-playback";
import { createSpeechTracker, type SpeechTracker } from "./speech-timing";
import { useSpeechVoices } from "./speech-voices";

const FAILURE_MESSAGE = "Couldn't read this text on this device.";

export type ReadAloudStatus = "idle" | "playing" | "paused";
export type ReadAloudRange = { start: number; end: number };

/**
 * Reads a text capture aloud in English, one short chunk at a time so long
 * passages aren't cut off. Playback can be paused, resumed, stopped, and
 * restarted at a different speed; the speed is remembered across sessions.
 * Word boundary events drive the spoken-word highlight, with an adaptive
 * timing model as a watchdog for engines that omit or delay them.
 */
export function useReadAloud(text: string) {
  const supported = isSpeechSupported();
  const readerId = `read-aloud:${useId()}`;
  const activeReaderId = useSyncExternalStore(subscribeToReadAloud, getActiveReaderId, () => null);
  const ownsQueue = activeReaderId === readerId;
  const chunks = useMemo(() => splitPassageForSpeechChunks(text), [text]);
  const [status, setStatus] = useState<ReadAloudStatus>("idle");
  const [starting, setStarting] = useState(false);
  const [spokenRange, setSpokenRange] = useState<ReadAloudRange | null>(null);
  const [rate, setRate] = useState<ReadAloudRate>(() => getStoredReadAloudRate());
  const voices = useSpeechVoices();

  const rateRef = useRef(rate);
  const voicesRef = useRef(voices);
  const chunkIndexRef = useRef(0);
  /** True only while this hook owns the engine's current queue. */
  const activeRef = useRef(false);
  /** A paused passage whose speed changed must restart rather than resume. */
  const restartOnResumeRef = useRef(false);
  const trackerRef = useRef<SpeechTracker | null>(null);
  const runRef = useRef<SpeechRun | null>(null);

  const stopTracker = useCallback(() => {
    trackerRef.current?.stop();
    trackerRef.current = null;
  }, []);

  const disposeRun = useCallback(() => {
    runRef.current?.dispose();
    runRef.current = null;
  }, []);

  useEffect(() => {
    voicesRef.current = voices;
  }, [voices]);

  // Another control claimed the single speech queue. Drop this control back to
  // idle without cancelling the new reader's audio; some engines never report
  // the interruption, so ownership is the reliable signal.
  useEffect(() => {
    if (ownsQueue || status === "idle") return;
    restartOnResumeRef.current = false;
    activeRef.current = false;
    disposeRun();
    stopTracker();
    setSpokenRange(null);
    setStarting(false);
    setStatus("idle");
  }, [ownsQueue, status, disposeRun, stopTracker]);

  // A different capture or a saved edit is a different passage; never keep
  // reading text that is no longer on screen.
  useEffect(() => {
    if (!activeRef.current) return;
    const owned = getActiveReaderId() === readerId;
    activeRef.current = false;
    restartOnResumeRef.current = false;
    disposeRun();
    stopTracker();
    setSpokenRange(null);
    setStarting(false);
    if (supported && owned) cancelSpeech(window.speechSynthesis);
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [disposeRun, stopTracker, text, supported, readerId]);

  useEffect(() => {
    return () => {
      disposeRun();
      stopTracker();
      const owned = getActiveReaderId() === readerId;
      const wasActive = activeRef.current;
      activeRef.current = false;
      if (supported && wasActive && owned) cancelSpeech(window.speechSynthesis);
      releaseReadAloud(readerId);
    };
  }, [disposeRun, stopTracker, supported, readerId]);

  const startRun = useCallback((remaining: SpeechChunk[], baseIndex: number, replace: boolean): SpeechRun => {
    const synth = window.speechSynthesis;
    const rateForRun = rateRef.current;
    const voice = pickEnglishVoice(voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices(), getStoredVoiceURI());

    return startSpeechRun({
      synth,
      replace,
      enqueue: attempt => {
        remaining.forEach((chunk, offset) => {
          const index = baseIndex + offset;
          const utterance = new SpeechSynthesisUtterance(chunk.text);
          utterance.lang = "en-US";
          utterance.rate = rateForRun;
          utterance.pitch = 1;
          if (voice) utterance.voice = voice;
          let tracker: SpeechTracker | null = null;
          attempt.play(utterance, {
            onStart: () => {
              chunkIndexRef.current = index;
              setStarting(false);
              const nextTracker = createSpeechTracker(chunk, {
                voice,
                rate: rateForRun,
                onRange: range => {
                  if (trackerRef.current !== nextTracker) return;
                  setSpokenRange(range);
                },
              });
              tracker = nextTracker;
              trackerRef.current = nextTracker;
              setStatus("playing");
              nextTracker.start();
            },
            onBoundary: event => {
              if (!tracker || trackerRef.current !== tracker) return;
              const name = event.name?.toLowerCase();
              if (name && name !== "word") return;
              tracker.boundary(event.charIndex);
            },
            onEnd: () => {
              tracker?.end();
              if (trackerRef.current === tracker) trackerRef.current = null;
              tracker = null;
              if (offset === remaining.length - 1) {
                activeRef.current = false;
                runRef.current?.dispose();
                runRef.current = null;
                releaseReadAloud(readerId);
                setStarting(false);
                setSpokenRange(null);
                setStatus("idle");
              }
            },
            onError: event => {
              tracker?.stop();
              if (trackerRef.current === tracker) trackerRef.current = null;
              tracker = null;
              const stillOwns = getActiveReaderId() === readerId;
              activeRef.current = false;
              runRef.current?.dispose();
              runRef.current = null;
              releaseReadAloud(readerId);
              setStarting(false);
              setSpokenRange(null);
              setStatus("idle");
              if (isSilentSpeechError(event.error)) return;
              if (stillOwns) cancelSpeech(synth);
              toast.error(FAILURE_MESSAGE);
            },
          });
        });
      },
      onStartTimeout: () => {
        activeRef.current = false;
        runRef.current = null;
        releaseReadAloud(readerId);
        setStarting(false);
        setSpokenRange(null);
        setStatus("idle");
        toast.error(FAILURE_MESSAGE);
      },
    });
  }, [readerId]);

  const begin = useCallback((fromIndex: number) => {
    if (!supported) return;
    const remaining = chunks.slice(fromIndex);
    const previousOwner = getActiveReaderId();
    const replace = runRef.current !== null || (previousOwner !== null && previousOwner !== readerId);
    disposeRun();
    stopTracker();
    setSpokenRange(null);
    if (remaining.length === 0) {
      activeRef.current = false;
      releaseReadAloud(readerId);
      setStarting(false);
      setStatus("idle");
      return;
    }
    // Claim the single speech queue first so a paused control from another card
    // resets even when cancel() reports nothing.
    claimReadAloud(readerId);
    activeRef.current = true;
    chunkIndexRef.current = fromIndex;
    setStarting(true);
    setStatus("playing");
    runRef.current = startRun(remaining, fromIndex, replace);
  }, [chunks, disposeRun, readerId, startRun, stopTracker, supported]);

  const play = useCallback(() => {
    if (!supported || chunks.length === 0) return;
    restartOnResumeRef.current = false;
    begin(0);
  }, [begin, chunks.length, supported]);

  const pause = useCallback(() => {
    if (!supported || status !== "playing" || starting) return;
    restartOnResumeRef.current = false;
    if (trackerRef.current) trackerRef.current.pause();
    window.speechSynthesis.pause?.();
    setStatus("paused");
  }, [starting, status, supported]);

  const resume = useCallback(() => {
    if (!supported || status !== "paused") return;
    if (restartOnResumeRef.current) {
      restartOnResumeRef.current = false;
      begin(chunkIndexRef.current);
      return;
    }
    window.speechSynthesis.resume?.();
    trackerRef.current?.resume();
    setStatus("playing");
  }, [begin, status, supported]);

  const stop = useCallback(() => {
    const wasActive = activeRef.current;
    restartOnResumeRef.current = false;
    activeRef.current = false;
    disposeRun();
    stopTracker();
    setSpokenRange(null);
    setStarting(false);
    const owned = getActiveReaderId() === readerId;
    // Never cancel a queue another reader now owns.
    if (supported && wasActive && owned) cancelSpeech(window.speechSynthesis);
    releaseReadAloud(readerId);
    setStatus("idle");
  }, [disposeRun, readerId, stopTracker, supported]);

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
    starting,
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

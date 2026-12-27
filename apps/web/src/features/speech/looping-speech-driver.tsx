import { useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";
import { getLoopingSpeech, publishLoopingSpeechPlayback, stopLoopingSpeech, subscribeToLoopingSpeech } from "./looping-speech-session";
import { plainSpeechChunk } from "./passage-speech";
import { getStoredReadAloudRate, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice } from "./speech";
import { createSpeechTracker, type SpeechTracker } from "./speech-timing";

/** Error codes the browser reports for our own cancel() calls — not real failures. */
const SILENT_ERROR_CODES = new Set(["canceled", "cancelled", "interrupted"]);

/**
 * Some engines silently drop a speak() issued in the same tick as cancel(),
 * so replacing another reader waits a beat for the cancel to flush first.
 */
const RESTART_DELAY_MS = 50;

/** A short breath between passes keeps the loop from sounding like a stutter. */
const LOOP_GAP_MS = 350;

/** The shared queue owner used by the looping reader. */
const LOOP_READER_ID = "looping-context";

/**
 * Drives the single looping context reader. Mounted once near the app root:
 * cards and detail controls only publish which Capture should loop, and this
 * component owns the utterance, the gap between passes, and queue ownership.
 *
 * It shares read-aloud-session with the passage readers, so starting one stops
 * the other instead of stacking two voices on the one browser speech queue.
 */
export function LoopingSpeechDriver() {
  const active = useSyncExternalStore(subscribeToLoopingSpeech, getLoopingSpeech, () => null);
  const activeReaderId = useSyncExternalStore(subscribeToReadAloud, getActiveReaderId, () => null);
  const supported = isSpeechSupported();
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  /** Incremented whenever the active Capture changes so stale events are ignored. */
  const generationRef = useRef(0);
  const gapTimerRef = useRef<number | null>(null);
  const trackerRef = useRef<SpeechTracker | null>(null);

  const stopTracker = () => {
    trackerRef.current?.stop();
    trackerRef.current = null;
  };

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    // getVoices() is often empty at first paint and fills in behind voiceschanged.
    const refreshVoices = () => {
      voicesRef.current = synth.getVoices();
    };
    refreshVoices();
    synth.addEventListener("voiceschanged", refreshVoices);
    return () => synth.removeEventListener("voiceschanged", refreshVoices);
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    generationRef.current += 1;
    const generation = generationRef.current;
    stopTracker();
    if (gapTimerRef.current !== null) {
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }

    if (!active) {
      // Only cancel the queue this reader still owns; another control may have
      // taken over between the stop request and this effect.
      if (getActiveReaderId() === LOOP_READER_ID) {
        window.speechSynthesis.cancel();
        releaseReadAloud(LOOP_READER_ID);
      }
      return;
    }

    const synth = window.speechSynthesis;
    // Claim first so a passage reader resets even when cancel() reports nothing.
    claimReadAloud(LOOP_READER_ID);
    const wasActive = synth.speaking || synth.pending;
    if (wasActive) synth.cancel();

    const speakOnce = () => {
      gapTimerRef.current = null;
      if (generation !== generationRef.current) return;
      if (getActiveReaderId() !== LOOP_READER_ID) return;
      const rate = getStoredReadAloudRate();
      const utterance = new SpeechSynthesisUtterance(active.text);
      utterance.lang = "en-US";
      utterance.rate = rate;
      utterance.pitch = 1;
      const voice = pickEnglishVoice(voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices(), getStoredVoiceURI());
      if (voice) utterance.voice = voice;
      const tracker = createSpeechTracker(plainSpeechChunk(active.text), {
        voice,
        rate,
        onRange: range => {
          if (generation !== generationRef.current) return;
          if (trackerRef.current !== tracker) return;
          publishLoopingSpeechPlayback(active.id, { range, status: "playing" });
        },
      });
      utterance.onstart = () => {
        if (generation !== generationRef.current) return;
        trackerRef.current = tracker;
        tracker.start();
      };
      utterance.onboundary = event => {
        if (generation !== generationRef.current) return;
        if (trackerRef.current !== tracker) return;
        const name = event.name?.toLowerCase();
        if (name && name !== "word") return;
        tracker.boundary(event.charIndex);
      };
      utterance.onend = () => {
        if (generation !== generationRef.current) return;
        tracker.end();
        if (trackerRef.current === tracker) trackerRef.current = null;
        publishLoopingSpeechPlayback(active.id, { range: null, status: "idle" });
        if (getActiveReaderId() !== LOOP_READER_ID) return;
        gapTimerRef.current = window.setTimeout(speakOnce, LOOP_GAP_MS);
      };
      utterance.onerror = event => {
        if (generation !== generationRef.current) return;
        tracker.stop();
        if (trackerRef.current === tracker) trackerRef.current = null;
        // A silent error means another control cancelled us, so its queue is
        // already gone — stop quietly instead of cancelling that control again.
        if (!SILENT_ERROR_CODES.has(event.error)) toast.error("Couldn't read this context on this device.");
        stopLoopingSpeech();
      };
      synth.speak(utterance);
    };

    if (wasActive) gapTimerRef.current = window.setTimeout(speakOnce, RESTART_DELAY_MS);
    else speakOnce();
  }, [active, supported]);

  // Another reader claimed the single speech queue. Drop the loop without
  // cancelling the new reader's audio; some engines never report the interruption.
  // Read the live owner rather than the render snapshot: the loop claims the
  // queue in the effect above, and an empty snapshot during that same commit
  // must not be mistaken for another reader.
  useEffect(() => {
    if (!supported || !active) return;
    const owner = getActiveReaderId();
    if (owner === null || owner === LOOP_READER_ID) return;
    stopLoopingSpeech();
  }, [active, activeReaderId, supported]);

  useEffect(() => () => {
    stopLoopingSpeech();
    generationRef.current += 1;
    stopTracker();
    if (gapTimerRef.current !== null) {
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }
    if (getActiveReaderId() === LOOP_READER_ID) {
      window.speechSynthesis.cancel();
      releaseReadAloud(LOOP_READER_ID);
    }
  }, []);

  return null;
}

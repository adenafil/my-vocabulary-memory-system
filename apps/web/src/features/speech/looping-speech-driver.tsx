import { useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";
import {
  getLoopingSpeech,
  publishLoopingSpeechPlayback,
  registerLoopingSpeechDriver,
  stopLoopingSpeech,
  subscribeToLoopingSpeech,
  type LoopingSpeech,
} from "./looping-speech-session";
import { plainSpeechChunk } from "./passage-speech";
import { cancelSpeech, getStoredReadAloudRate, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice } from "./speech";
import { isSilentSpeechError, startSpeechRun, type SpeechRun } from "./speech-playback";
import { getSpeechVoicesSnapshot } from "./speech-voices";
import { createSpeechTracker, type SpeechTracker } from "./speech-timing";

/** A short breath between passes keeps the loop from sounding like a stutter. */
const LOOP_GAP_MS = 350;

/** The shared queue owner used by the looping reader. */
const LOOP_READER_ID = "looping-context";

/**
 * Drives the single looping context reader. Mounted once near the app root:
 * cards and detail controls only publish which Capture should loop, and this
 * component starts the first pass synchronously from that tap, then owns the
 * utterance, the gap between passes, and queue ownership.
 *
 * It shares read-aloud-session with the passage readers and pronunciation
 * buttons, so starting one stops the other instead of stacking voices on the
 * one browser speech queue.
 */
export function LoopingSpeechDriver() {
  const active = useSyncExternalStore(subscribeToLoopingSpeech, getLoopingSpeech, () => null);
  const activeReaderId = useSyncExternalStore(subscribeToReadAloud, getActiveReaderId, () => null);
  const supported = isSpeechSupported();
  const runRef = useRef<SpeechRun | null>(null);
  const gapTimerRef = useRef<number | null>(null);
  const trackerRef = useRef<SpeechTracker | null>(null);

  useEffect(() => {
    if (!supported) return;

    const stopTracker = () => {
      trackerRef.current?.stop();
      trackerRef.current = null;
    };

    const clearGap = () => {
      if (gapTimerRef.current === null) return;
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    };

    const clearActivePlayback = () => {
      runRef.current?.dispose();
      runRef.current = null;
      clearGap();
      stopTracker();
    };

    const stopLocal = () => {
      clearActivePlayback();
      // Only cancel the queue this reader still owns; another control may have
      // taken over between the stop request and this callback.
      if (getActiveReaderId() !== LOOP_READER_ID) return;
      cancelSpeech(window.speechSynthesis);
      releaseReadAloud(LOOP_READER_ID);
    };

    const speakPass = (speech: LoopingSpeech, replace: boolean) => {
      const current = getLoopingSpeech();
      if (!current || current.id !== speech.id || current.text !== speech.text) return;
      if (getActiveReaderId() !== LOOP_READER_ID) return;
      const synth = window.speechSynthesis;
      runRef.current?.dispose();
      runRef.current = null;

      runRef.current = startSpeechRun({
        synth,
        replace,
        enqueue: attempt => {
          const rate = getStoredReadAloudRate();
          const utterance = new SpeechSynthesisUtterance(speech.text);
          utterance.lang = "en-US";
          utterance.rate = rate;
          utterance.pitch = 1;
          const voices = getSpeechVoicesSnapshot();
          const voice = pickEnglishVoice(voices.length > 0 ? voices : synth.getVoices(), getStoredVoiceURI());
          if (voice) utterance.voice = voice;
          let tracker: SpeechTracker | null = null;

          attempt.play(utterance, {
            onStart: () => {
              tracker = createSpeechTracker(plainSpeechChunk(speech.text), {
                voice,
                rate,
                onRange: range => {
                  if (trackerRef.current !== tracker) return;
                  const still = getLoopingSpeech();
                  if (!still || still.id !== speech.id) return;
                  publishLoopingSpeechPlayback(speech.id, { range, status: "playing" });
                },
              });
              trackerRef.current = tracker;
              tracker.start();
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
              const still = getLoopingSpeech();
              if (!still || still.id !== speech.id) return;
              publishLoopingSpeechPlayback(speech.id, { range: null, status: "idle" });
              if (getActiveReaderId() !== LOOP_READER_ID) return;
              runRef.current?.dispose();
              runRef.current = null;
              clearGap();
              gapTimerRef.current = window.setTimeout(() => {
                gapTimerRef.current = null;
                speakPass(speech, false);
              }, LOOP_GAP_MS);
            },
            onError: event => {
              tracker?.stop();
              if (trackerRef.current === tracker) trackerRef.current = null;
              tracker = null;
              // A silent error means another control cancelled us, so its queue
              // is already gone — stop quietly instead of cancelling it again.
              if (!isSilentSpeechError(event.error)) toast.error("Couldn't read this context on this device.");
              stopLoopingSpeech();
            },
          });
        },
        onStartTimeout: () => {
          toast.error("Couldn't read this context on this device.");
          stopLoopingSpeech();
        },
      });
    };

    const startLoop = (speech: LoopingSpeech) => {
      const previousOwner = getActiveReaderId();
      const replace = runRef.current !== null || gapTimerRef.current !== null || (previousOwner !== null && previousOwner !== LOOP_READER_ID);
      clearActivePlayback();
      // Claim first so a passage reader resets even when cancel() reports nothing.
      claimReadAloud(LOOP_READER_ID);
      // Started directly from the store call (inside the tap handler) so iOS
      // and Android keep the user gesture for the first utterance.
      speakPass(speech, replace);
    };

    const unregister = registerLoopingSpeechDriver({ start: startLoop, stop: stopLocal });
    return () => {
      unregister();
      stopLocal();
      stopLoopingSpeech();
    };
  }, [supported]);

  // Another reader claimed the single speech queue. Drop the loop without
  // cancelling the new reader's audio; some engines never report the interruption.
  useEffect(() => {
    if (!supported || !active) return;
    const owner = getActiveReaderId();
    if (owner === null || owner === LOOP_READER_ID) return;
    stopLoopingSpeech();
  }, [active, activeReaderId, supported]);

  return null;
}

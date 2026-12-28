import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { claimReadAloud, getActiveReaderId, releaseReadAloud, subscribeToReadAloud } from "./read-aloud-session";
import { cancelSpeech, getStoredVoiceURI, isSpeechSupported, pickEnglishVoice } from "./speech";
import { isSilentSpeechError, startSpeechRun, type SpeechRun } from "./speech-playback";
import { useSpeechVoices } from "./speech-voices";

const FAILURE_MESSAGE = "Couldn't play pronunciation on this device.";

/**
 * Reads text aloud in English through the Web Speech API.
 * Voice selection uses the preference saved by the pronunciation picker when
 * it is still installed, falling back to the best installed en-US voice (any
 * English voice when no en-US exists); devices without one still get the
 * en-US language tag.
 */
export function useSpeechSynthesis() {
  const supported = isSpeechSupported();
  const ownerId = `pronounce:${useId()}`;
  const voices = useSpeechVoices();
  const ownsQueue = useSyncExternalStore(
    subscribeToReadAloud,
    () => getActiveReaderId() === ownerId,
    () => false,
  );
  const [speaking, setSpeaking] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const runRef = useRef<SpeechRun | null>(null);

  // Another control claimed the single speech queue. Drop our visual state
  // without touching its audio; some engines cancel silently.
  useEffect(() => {
    if (ownsQueue) return;
    startingRef.current = false;
    runRef.current?.dispose();
    runRef.current = null;
    setStarting(false);
    setSpeaking(false);
  }, [ownsQueue]);

  useEffect(() => {
    return () => {
      startingRef.current = false;
      runRef.current?.dispose();
      runRef.current = null;
      if (getActiveReaderId() !== ownerId) return;
      if (supported) cancelSpeech(window.speechSynthesis);
      releaseReadAloud(ownerId);
    };
  }, [ownerId, supported]);

  const speak = useCallback((text: string) => {
    const content = text.trim();
    if (!supported || !content) return;
    // A second tap while this control's first utterance is still starting must
    // not cancel it and begin the wait all over again.
    if (startingRef.current && getActiveReaderId() === ownerId) return;
    const synth = window.speechSynthesis;
    const previousOwner = getActiveReaderId();
    const replace = runRef.current !== null || (previousOwner !== null && previousOwner !== ownerId);
    runRef.current?.dispose();
    runRef.current = null;
    claimReadAloud(ownerId);
    startingRef.current = true;
    setStarting(true);
    setSpeaking(false);

    const finish = () => {
      startingRef.current = false;
      runRef.current?.dispose();
      runRef.current = null;
      setStarting(false);
      setSpeaking(false);
      if (getActiveReaderId() === ownerId) releaseReadAloud(ownerId);
    };

    runRef.current = startSpeechRun({
      synth,
      replace,
      enqueue: attempt => {
        const utterance = new SpeechSynthesisUtterance(content);
        utterance.lang = "en-US";
        utterance.rate = 1;
        utterance.pitch = 1;
        const voice = pickEnglishVoice(voices.length > 0 ? voices : synth.getVoices(), getStoredVoiceURI());
        if (voice) utterance.voice = voice;
        attempt.play(utterance, {
          onStart: () => {
            startingRef.current = false;
            setStarting(false);
            setSpeaking(true);
          },
          onEnd: finish,
          onError: event => {
            const silent = isSilentSpeechError(event.error);
            finish();
            if (!silent) toast.error(FAILURE_MESSAGE);
          },
        });
      },
      onStartTimeout: () => {
        finish();
        toast.error(FAILURE_MESSAGE);
      },
    });
  }, [ownerId, supported, voices]);

  return { supported, speaking, starting, speak };
}

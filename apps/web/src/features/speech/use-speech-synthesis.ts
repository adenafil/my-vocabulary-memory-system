import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getStoredVoiceURI, isSpeechSupported, pickEnglishVoice } from "./speech";

/** Error codes the browser reports for our own cancel() calls — not real failures. */
const SILENT_ERROR_CODES = new Set(["canceled", "cancelled", "interrupted"]);

/**
 * Some engines silently drop a speak() issued in the same tick as cancel(),
 * so an interrupting click waits a beat for the cancel to flush first.
 */
const RESTART_DELAY_MS = 50;

/**
 * Reads text aloud in English through the Web Speech API.
 * Voice selection uses the preference saved by the pronunciation picker when
 * it is still installed, falling back to the best installed en-US voice (any
 * English voice when no en-US exists); devices without one still get the
 * en-US language tag.
 */
export function useSpeechSynthesis() {
  const supported = isSpeechSupported();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    supported ? window.speechSynthesis.getVoices() : [],
  );
  const [speaking, setSpeaking] = useState(false);
  const restartTimerRef = useRef<number | null>(null);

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
    return () => {
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
      // Navigating away mid-word shouldn't leave audio playing with no visible
      // control to stop it.
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported]);

  const speak = useCallback((text: string) => {
    const content = text.trim();
    if (!supported || !content) return;
    const synth = window.speechSynthesis;
    // A newer click supersedes a restart that is still waiting for its cancel to flush.
    const flushPending = restartTimerRef.current !== null;
    if (flushPending) window.clearTimeout(restartTimerRef.current!);
    // An idle engine needs no cancel, which also keeps first play on the direct
    // path; an active one is cancelled so re-clicks never queue overlapping audio.
    const wasActive = synth.speaking || synth.pending;
    if (wasActive) synth.cancel();
    const start = () => {
      restartTimerRef.current = null;
      const utterance = new SpeechSynthesisUtterance(content);
      utterance.lang = "en-US";
      utterance.rate = 1;
      utterance.pitch = 1;
      const voice = pickEnglishVoice(voices.length > 0 ? voices : synth.getVoices(), getStoredVoiceURI());
      if (voice) utterance.voice = voice;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = event => {
        setSpeaking(false);
        if (SILENT_ERROR_CODES.has(event.error)) return;
        toast.error("Couldn't play pronunciation on this device.");
      };
      synth.speak(utterance);
    };
    // A click during a pending flush waits its turn rather than speaking into it.
    if (wasActive || flushPending) restartTimerRef.current = window.setTimeout(start, RESTART_DELAY_MS);
    else start();
  }, [supported, voices]);

  return { supported, speaking, speak };
}

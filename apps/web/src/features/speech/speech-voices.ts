import { useSyncExternalStore } from "react";
import { isSpeechSupported } from "./speech";

const EMPTY_VOICES: SpeechSynthesisVoice[] = [];

let snapshotSynth: SpeechSynthesis | null = null;
let snapshot: SpeechSynthesisVoice[] = EMPTY_VOICES;
let listeningSynth: SpeechSynthesis | null = null;
const listeners = new Set<() => void>();

function refreshVoices(): void {
  if (!isSpeechSupported()) return;
  const synth = window.speechSynthesis;
  snapshotSynth = synth;
  snapshot = synth.getVoices();
  for (const listener of [...listeners]) listener();
}

function startListening(synth: SpeechSynthesis): void {
  if (listeningSynth === synth) return;
  listeningSynth?.removeEventListener?.("voiceschanged", refreshVoices);
  listeningSynth = synth;
  synth.addEventListener?.("voiceschanged", refreshVoices);
}

function stopListeningIfUnused(): void {
  if (listeners.size > 0 || !listeningSynth) return;
  listeningSynth.removeEventListener?.("voiceschanged", refreshVoices);
  listeningSynth = null;
}

/** The current voice catalogue, refreshed once per browser engine and on voiceschanged. */
export function getSpeechVoicesSnapshot(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return EMPTY_VOICES;
  const synth = window.speechSynthesis;
  if (snapshotSynth !== synth) {
    snapshotSynth = synth;
    snapshot = synth.getVoices();
  }
  return snapshot;
}

/** Subscribes to voice catalogue changes; also attaches the shared voiceschanged listener. */
export function subscribeSpeechVoices(listener: () => void): () => void {
  if (!isSpeechSupported()) return () => {};
  const synth = window.speechSynthesis;
  getSpeechVoicesSnapshot();
  listeners.add(listener);
  startListening(synth);
  return () => {
    listeners.delete(listener);
    stopListeningIfUnused();
  };
}

/** Warms voices and the engine's voice catalogue once when the app opens. */
export function preloadSpeechVoices(): () => void {
  return subscribeSpeechVoices(() => {});
}

/** Shared voice catalogue for every speech surface in the app. */
export function useSpeechVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(subscribeSpeechVoices, getSpeechVoicesSnapshot, () => EMPTY_VOICES);
}

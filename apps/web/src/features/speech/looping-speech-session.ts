import type { SpeechRange } from "./speech-text";

/**
 * One looping reader per page. The Web Speech API exposes a single speech
 * queue, and a looping reader keeps re-queuing after every utterance, so the
 * app needs one owner that every card and detail control can agree on.
 */

type Listener = () => void;

export type LoopingSpeech = {
  /** The Capture being read; two surfaces for one Capture share this id. */
  id: string;
  /** Plain text, already stripped of markdown. */
  text: string;
};

export type LoopingSpeechPlayback = {
  id: string;
  status: "idle" | "playing";
  range: SpeechRange | null;
};

type LoopingSpeechDriver = {
  /** Called synchronously from the starting tap so mobile engines keep the gesture. */
  start(speech: LoopingSpeech): void;
  /** Stops local playback and timers; ownership is checked by the driver. */
  stop(): void;
};

let active: LoopingSpeech | null = null;
let playback: LoopingSpeechPlayback | null = null;
let driver: LoopingSpeechDriver | null = null;
const listeners = new Set<Listener>();
const playbackListeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) listener();
}

function notifyPlayback() {
  for (const listener of playbackListeners) listener();
}

function clearPlayback() {
  if (!playback) return;
  playback = null;
  notifyPlayback();
}

/** The Capture that currently owns the looping reader, if any. */
export function getLoopingSpeech(): LoopingSpeech | null {
  return active;
}

/** The spoken word range and playback status for the active loop, if any. */
export function getLoopingSpeechPlayback(): LoopingSpeechPlayback | null {
  return playback;
}

/**
 * The active loop's playback for one Capture. Cards that are not looping
 * keep getting `null`, so an active highlight does not re-render the grid.
 */
export function getLoopingSpeechPlaybackFor(id: string): LoopingSpeechPlayback | null {
  return playback?.id === id ? playback : null;
}

/** Connects the mounted looping playback driver to the shared session store. */
export function registerLoopingSpeechDriver(next: LoopingSpeechDriver): () => void {
  driver = next;
  return () => {
    if (driver === next) driver = null;
  };
}

/** Starts or replaces the looping reader. */
export function startLoopingSpeech(next: LoopingSpeech): void {
  if (active?.id === next.id && active.text === next.text) return;
  active = next;
  playback = { id: next.id, status: "idle", range: null };
  notify();
  notifyPlayback();
  driver?.start(next);
}

/**
 * Stops the looping reader. Passing an id stops it only when that Capture
 * still owns the reader, so a stale control cannot silence a newer card.
 */
export function stopLoopingSpeech(id?: string): void {
  if (!active) return;
  if (id !== undefined && active.id !== id) return;
  active = null;
  clearPlayback();
  notify();
  driver?.stop();
}

/**
 * Stops the reader only when the active Capture is one of `ids`. Ending a
 * selection must silence the selected reader without touching a loop owned by
 * a capture outside it.
 */
export function stopLoopingSpeechForIds(ids: readonly string[]): void {
  if (!active || !ids.includes(active.id)) return;
  stopLoopingSpeech(active.id);
}

/** Starts the reader, or stops it when that Capture already owns the reader. */
export function toggleLoopingSpeech(next: LoopingSpeech): void {
  if (active?.id === next.id) {
    stopLoopingSpeech();
    return;
  }
  startLoopingSpeech(next);
}

/** Publishes the spoken range for the driver without changing ownership. */
export function publishLoopingSpeechPlayback(
  id: string,
  next: { status?: LoopingSpeechPlayback["status"]; range?: SpeechRange | null },
): void {
  if (!active || active.id !== id) return;
  const current = playback?.id === id ? playback : { id, status: "idle" as const, range: null };
  const range = next.range === undefined ? current.range : next.range;
  const status = next.status ?? current.status;
  if (current.status === status && current.range?.start === range?.start && current.range?.end === range?.end) return;
  playback = { id, status, range };
  notifyPlayback();
}

/** Subscribes ownership changes for useSyncExternalStore. */
export function subscribeToLoopingSpeech(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribes spoken-range changes for useSyncExternalStore. */
export function subscribeToLoopingSpeechPlayback(listener: Listener): () => void {
  playbackListeners.add(listener);
  return () => {
    playbackListeners.delete(listener);
  };
}

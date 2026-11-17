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

let active: LoopingSpeech | null = null;
const listeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) listener();
}

/** The Capture that currently owns the looping reader, if any. */
export function getLoopingSpeech(): LoopingSpeech | null {
  return active;
}

/** Starts or replaces the looping reader. */
export function startLoopingSpeech(next: LoopingSpeech): void {
  if (active?.id === next.id && active.text === next.text) return;
  active = next;
  notify();
}

/**
 * Stops the looping reader. Passing an id stops it only when that Capture
 * still owns the reader, so a stale control cannot silence a newer card.
 */
export function stopLoopingSpeech(id?: string): void {
  if (!active) return;
  if (id !== undefined && active.id !== id) return;
  active = null;
  notify();
}

/**
 * Stops the reader only when the active Capture is one of `ids`. Ending a
 * selection must silence the selected reader without touching a loop owned by
 * a capture outside it.
 */
export function stopLoopingSpeechForIds(ids: readonly string[]): void {
  if (!active || !ids.includes(active.id)) return;
  active = null;
  notify();
}

/** Starts the reader, or stops it when that Capture already owns the reader. */
export function toggleLoopingSpeech(next: LoopingSpeech): void {
  if (active?.id === next.id) {
    stopLoopingSpeech();
    return;
  }
  startLoopingSpeech(next);
}

/** Subscribes ownership changes for useSyncExternalStore. */
export function subscribeToLoopingSpeech(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

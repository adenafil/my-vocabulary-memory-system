/**
 * The Web Speech API exposes one speech queue per page, so two speech controls
 * can never truly play at once. This tiny store tracks which control owns that
 * queue. Controls subscribe to it and reset their own state when another takes
 * over — some engines cancel silently, without firing the event a local control
 * would need to notice.
 */

type Listener = () => void;

let activeReaderId: string | null = null;
const listeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) listener();
}

/** The control that currently owns the browser's speech queue. */
export function getActiveReaderId(): string | null {
  return activeReaderId;
}

/** Claims the queue for a control, retiring whichever control owned it before. */
export function claimReadAloud(readerId: string): void {
  if (activeReaderId === readerId) return;
  activeReaderId = readerId;
  notify();
}

/** Releases the queue only when this control still owns it. */
export function releaseReadAloud(readerId: string): void {
  if (activeReaderId !== readerId) return;
  activeReaderId = null;
  notify();
}

/** Subscribes ownership changes for useSyncExternalStore. */
export function subscribeToReadAloud(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

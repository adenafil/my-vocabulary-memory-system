/**
 * The Web Speech API exposes one speech queue per page, so two read-aloud
 * controls can never truly play at once. This tiny store tracks which reader
 * owns that queue. Controls subscribe to it and reset their own idle state when
 * another reader takes over — some engines cancel silently, without firing the
 * event a local control would need to notice.
 */

type Listener = () => void;

let activeReaderId: string | null = null;
const listeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) listener();
}

/** The reader that currently owns the browser's speech queue. */
export function getActiveReaderId(): string | null {
  return activeReaderId;
}

/** Claims the queue for a reader, retiring whichever reader owned it before. */
export function claimReadAloud(readerId: string): void {
  if (activeReaderId === readerId) return;
  activeReaderId = readerId;
  notify();
}

/** Releases the queue only when this reader still owns it. */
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

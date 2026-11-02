/** Where the page-zoom lock remembers the choice. It is device-local, like the skin. */
export const ZOOM_LOCK_STORAGE_KEY = "wordkeep-lock-zoom";

/** Internal notification so the settings switch re-renders after a local change. */
export const ZOOM_LOCK_EVENT = "wordkeep:zoom-lock";

/** Keep this in sync with the viewport meta in apps/web/index.html. */
export const DEFAULT_VIEWPORT = "width=device-width, initial-scale=1.0, viewport-fit=cover";
export const LOCKED_VIEWPORT = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover";

function readStoredZoomLock(): boolean {
  try {
    return window.localStorage.getItem(ZOOM_LOCK_STORAGE_KEY) === "1";
  } catch {
    // Blocked storage (private mode, embedded webviews) simply leaves zoom on.
    return false;
  }
}

/**
 * What this page is applying. The `data-zoom-lock` attribute also records the
 * current choice, so a blocked or read-only storage write costs persistence
 * but not the lock itself. Before the first apply the attribute is absent and
 * the stored value answers instead.
 */
export function isZoomLockEnabled(): boolean {
  if (typeof document === "undefined") return false;
  const applied = document.documentElement.dataset.zoomLock;
  if (applied === "on") return true;
  if (applied === "off") return false;
  return readStoredZoomLock();
}

/**
 * Applies the lock to the current document. The viewport meta is the main
 * signal for mobile browsers; the data attribute drives the touch-action rule
 * in globals.css. Desktop keyboard shortcuts and the browser menu cannot be
 * blocked from a web page, so this is deliberately best-effort.
 */
export function applyZoomLock(enabled: boolean): void {
  if (typeof document === "undefined") return;

  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport) viewport.setAttribute("content", enabled ? LOCKED_VIEWPORT : DEFAULT_VIEWPORT);

  document.documentElement.dataset.zoomLock = enabled ? "on" : "off";
}

export function setZoomLockEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;

  try {
    if (enabled) window.localStorage.setItem(ZOOM_LOCK_STORAGE_KEY, "1");
    else window.localStorage.removeItem(ZOOM_LOCK_STORAGE_KEY);
  } catch {
    // The lock still applies for this page view when storage is blocked.
  }
  applyZoomLock(enabled);
  window.dispatchEvent(new Event(ZOOM_LOCK_EVENT));
}

/**
 * Notifies on lock changes from this page or another tab. A storage change
 * drops the applied record first so the stored choice answers even if a
 * subscriber reads before `installZoomLock` re-applies it.
 */
export function subscribeZoomLock(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== ZOOM_LOCK_STORAGE_KEY) return;
    // Another tab's choice wins over whatever this page applied.
    delete document.documentElement.dataset.zoomLock;
    onChange();
  };
  window.addEventListener(ZOOM_LOCK_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(ZOOM_LOCK_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Wires the global guards once per page. Wheel zoom and Safari's gesture
 * events are cancelled only while the lock is on, so turning it off restores
 * normal browser behaviour immediately.
 */
export function installZoomLock(): () => void {
  if (typeof window === "undefined") return () => undefined;

  const apply = () => applyZoomLock(isZoomLockEnabled());
  apply();

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey || !isZoomLockEnabled()) return;
    // Ctrl + wheel is also how trackpads report a pinch on desktop Chrome.
    event.preventDefault();
  };
  const onGesture = (event: Event) => {
    if (isZoomLockEnabled()) event.preventDefault();
  };

  const unsubscribe = subscribeZoomLock(apply);
  window.addEventListener("wheel", onWheel, { passive: false, capture: true });
  window.addEventListener("gesturestart", onGesture, { passive: false });
  window.addEventListener("gesturechange", onGesture, { passive: false });

  return () => {
    unsubscribe();
    window.removeEventListener("wheel", onWheel, { capture: true });
    window.removeEventListener("gesturestart", onGesture);
    window.removeEventListener("gesturechange", onGesture);
  };
}

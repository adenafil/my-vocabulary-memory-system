const RELOAD_GUARD_MS = 10_000;
const RELOAD_KEY = "wordkeep-chunk-reload-at";

type ReloadStorage = Pick<Storage, "getItem" | "setItem">;

type StaleChunkOptions = {
  reload?: (() => void) | undefined;
  storage?: ReloadStorage | null | undefined;
  now?: (() => number) | undefined;
};

function sessionStorageOrNull(): ReloadStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * A deploy replaces every hashed chunk. A tab that loaded the previous build
 * asks for chunks that no longer exist and the Pages SPA fallback answers with
 * index.html, so the dynamic import fails with a confusing MIME error. Reload
 * once to pick up the new index and its chunk hashes; the guard keeps a broken
 * deploy from turning that into a reload loop.
 */
export function watchForStaleChunks(options: StaleChunkOptions = {}) {
  const reload = options.reload ?? (() => window.location.reload());
  const now = options.now ?? Date.now;
  const storage = options.storage === undefined ? sessionStorageOrNull() : options.storage;

  const onPreloadError = (event: Event) => {
    if (!storage) return;
    try {
      const stored = storage.getItem(RELOAD_KEY);
      const last = stored === null ? null : Number(stored);
      const at = now();
      if (last !== null && Number.isFinite(last) && at - last < RELOAD_GUARD_MS) return;
      storage.setItem(RELOAD_KEY, String(at));
    } catch {
      // Without a reliable guard, leave the original error for the error page
      // instead of risking a reload loop.
      return;
    }

    // Vite only rethrows the import error when the event is not cancelled.
    event.preventDefault();
    reload();
  };

  window.addEventListener("vite:preloadError", onPreloadError);
  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}

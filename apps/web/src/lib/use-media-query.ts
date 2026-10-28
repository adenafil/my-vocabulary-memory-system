import { useCallback, useSyncExternalStore } from "react";

function readMediaQuery(query: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(query);
}

/**
 * Subscribe to a CSS media query. The server and environments without
 * `matchMedia` (older browsers, jsdom) fall back to `false`, so the default
 * layout is the desktop one and the mobile-only behaviour stays opt-in.
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const media = readMediaQuery(query);
    if (!media) return () => {};
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, [query]);

  const getSnapshot = useCallback(() => readMediaQuery(query)?.matches ?? fallback, [fallback, query]);
  const getServerSnapshot = useCallback(() => fallback, [fallback]);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

import { useMediaQuery } from "@/lib/use-media-query";

const DISPLAY_MODE_QUERY = "(display-mode: standalone)";

/** True when the page runs from a home-screen install rather than a browser tab. */
export function isStandalone() {
  if (typeof window === "undefined") return false;
  const display = typeof window.matchMedia === "function" && window.matchMedia(DISPLAY_MODE_QUERY).matches;
  const ios = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return display || ios;
}

/** Reads the install display mode and follows display-mode changes. */
export function useIsStandalone() {
  const display = useMediaQuery(DISPLAY_MODE_QUERY);
  const ios = typeof window !== "undefined" && (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return display || ios;
}

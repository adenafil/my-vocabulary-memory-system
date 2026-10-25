import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { subscribeToActiveScroll } from "./active-scroll-root";

/** Near the top the shell chrome is always available, regardless of direction. */
export const CHROME_ALWAYS_VISIBLE_TOP = 16;
/** A short downward scroll on a short page must not peel the chrome away. */
export const CHROME_HIDE_AFTER = 64;
/** Accumulated movement needed before the direction counts, so jitter is ignored. */
export const CHROME_DIRECTION_DELTA = 6;

export type ChromeScrollState = {
  hidden: boolean;
  lastY: number;
  up: number;
  down: number;
};

/**
 * Direction-aware shell chrome state. Downward movement accumulates until the
 * page is past the top guard, upward movement anywhere brings the chrome back.
 * Accumulating (rather than comparing single events) keeps slow scrolls and
 * trackpad jitter from fighting the chrome.
 */
export function nextChromeScrollState(state: ChromeScrollState, scrollTop: number): ChromeScrollState {
  if (!Number.isFinite(scrollTop)) return state;
  if (scrollTop <= CHROME_ALWAYS_VISIBLE_TOP) {
    return { hidden: false, lastY: scrollTop, up: 0, down: 0 };
  }

  const delta = scrollTop - state.lastY;
  const up = delta < 0 ? state.up - delta : 0;
  const down = delta > 0 ? state.down + delta : 0;
  let hidden = state.hidden;
  if (up >= CHROME_DIRECTION_DELTA) hidden = false;
  else if (down >= CHROME_DIRECTION_DELTA && scrollTop > CHROME_HIDE_AFTER) hidden = true;

  return { hidden, lastY: scrollTop, up, down };
}

/**
 * Hide the shell header and bottom bar while reading downwards, and bring both
 * back on any upward scroll. Pass `enabled: false` on layouts where the chrome
 * occupies its own flex slot (the full-height Moments feed), because moving it
 * there would leave a gap instead of revealing content beneath it.
 */
export function useAutoHideChrome(enabled = true): boolean {
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(false);
  const [trackedPath, setTrackedPath] = useState(pathname);
  const state = useRef<ChromeScrollState>({ hidden: false, lastY: 0, up: 0, down: 0 });

  // Reset before paint when the route changes, so the next page never inherits
  // hidden chrome for a frame.
  if (trackedPath !== pathname) {
    setTrackedPath(pathname);
    setHidden(false);
  }

  useEffect(() => {
    state.current = { hidden: false, lastY: 0, up: 0, down: 0 };
    setHidden(false);
    if (!enabled) return;

    // The first snapshot only seeds the starting position. Opening a saved
    // scroll position must not count as a downward scroll.
    let primed = false;
    return subscribeToActiveScroll(({ top }) => {
      if (!primed) {
        primed = true;
        state.current = { hidden: false, lastY: top, up: 0, down: 0 };
        return;
      }
      const next = nextChromeScrollState(state.current, top);
      state.current = next;
      setHidden(next.hidden);
    });
  }, [pathname, enabled]);

  return hidden;
}

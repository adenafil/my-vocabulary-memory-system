import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { subscribeToActiveScroll } from "./active-scroll-root";

/** Fraction of the scrollable distance travelled, clamped to 0–1. */
export function getScrollProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const distance = scrollHeight - clientHeight;
  if (!Number.isFinite(distance) || distance <= 0) return 0;
  return Math.min(1, Math.max(0, scrollTop / distance));
}

/**
 * The header's bottom rail. It grows continuously from 0 to 100% with the
 * active scroll container: the document on normal pages, or a page-level
 * `[data-scroll-root]` such as the Moments feed.
 */
export function ScrollProgress() {
  const { pathname } = useLocation();
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;

    element.style.setProperty("--scroll-progress", "0");
    return subscribeToActiveScroll(({ top, height, clientHeight }) => {
      element.style.setProperty("--scroll-progress", String(getScrollProgress(top, height, clientHeight)));
    });
  }, [pathname]);

  return (
    <div ref={bar} aria-hidden="true" data-scroll-progress="true" className="scroll-progress h-0.5 w-full">
      <span className="scroll-progress-fill" />
    </div>
  );
}

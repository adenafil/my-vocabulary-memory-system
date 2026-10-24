import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

/** Fraction of the scrollable distance travelled, clamped to 0–1. */
export function getScrollProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const distance = scrollHeight - clientHeight;
  if (!Number.isFinite(distance) || distance <= 0) return 0;
  return Math.min(1, Math.max(0, scrollTop / distance));
}

type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

function readMetrics(root: HTMLElement | null): ScrollMetrics {
  if (root) {
    return { scrollTop: root.scrollTop, scrollHeight: root.scrollHeight, clientHeight: root.clientHeight };
  }
  const scroller = document.scrollingElement ?? document.documentElement;
  return {
    scrollTop: window.scrollY || scroller.scrollTop || 0,
    scrollHeight: scroller.scrollHeight,
    clientHeight: scroller.clientHeight || window.innerHeight,
  };
}

function scheduleFrame(callback: () => void): number {
  if (typeof requestAnimationFrame !== "function") {
    callback();
    return 0;
  }
  return requestAnimationFrame(callback);
}

function cancelFrame(id: number) {
  if (id && typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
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

    let root: HTMLElement | null = null;
    let listening = false;
    let frame = 0;
    let framePending = false;
    let syncFrame = 0;
    let syncPending = false;
    let resizeObserver: ResizeObserver | null = null;

    const paint = () => {
      const metrics = readMetrics(root);
      element.style.setProperty("--scroll-progress", String(getScrollProgress(metrics.scrollTop, metrics.scrollHeight, metrics.clientHeight)));
    };

    const measure = () => {
      if (framePending) return;
      framePending = true;
      frame = scheduleFrame(() => {
        framePending = false;
        frame = 0;
        paint();
      });
    };

    const observeRoot = () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (typeof ResizeObserver !== "function") return;
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(root ?? document.body);
    };

    const attach = () => {
      const next = document.querySelector<HTMLElement>("[data-scroll-root]");
      if (listening && next === root) return;
      if (listening) {
        if (root) root.removeEventListener("scroll", measure);
        else window.removeEventListener("scroll", measure);
      }
      root = next;
      if (root) root.addEventListener("scroll", measure, { passive: true });
      else window.addEventListener("scroll", measure, { passive: true });
      listening = true;
      observeRoot();
      measure();
    };

    const queueAttach = () => {
      if (syncPending) return;
      syncPending = true;
      syncFrame = scheduleFrame(() => {
        syncPending = false;
        syncFrame = 0;
        attach();
      });
    };

    element.style.setProperty("--scroll-progress", "0");
    window.addEventListener("resize", measure);
    const mutations = new MutationObserver(queueAttach);
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-scroll-root"],
    });
    attach();

    return () => {
      cancelFrame(frame);
      cancelFrame(syncFrame);
      window.removeEventListener("resize", measure);
      if (listening) {
        if (root) root.removeEventListener("scroll", measure);
        else window.removeEventListener("scroll", measure);
      }
      resizeObserver?.disconnect();
      mutations.disconnect();
    };
  }, [pathname]);

  return (
    <div ref={bar} aria-hidden="true" data-scroll-progress="true" className="scroll-progress h-1.5 w-full border-y-2 border-ink">
      <span className="scroll-progress-fill" />
    </div>
  );
}

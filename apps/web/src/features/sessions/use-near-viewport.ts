import { useLayoutEffect, useRef, useState } from "react";

/**
 * Keeps one list row's DOM light until it is close enough to be read. The
 * first check runs before paint so rows already on screen never flash a
 * lightweight preview, and one viewport of margin on each side mounts the full
 * row before it scrolls into view.
 */
export function useNearViewport<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);

  useLayoutEffect(() => {
    if (near) return;
    const element = ref.current;
    if (!element) return;
    // Environments without IntersectionObserver (jsdom, older browsers) render
    // the full row immediately rather than leaving it as a preview forever.
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const viewport = window.innerHeight || 800;
    const margin = Math.max(320, viewport);
    const rect = element.getBoundingClientRect();
    if (rect.bottom >= -margin && rect.top <= viewport + margin) {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNear(true);
    }, { rootMargin: `${margin}px 0px` });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);

  return { ref, near };
}

import { useCallback, useEffect, useSyncExternalStore } from "react";

export type ReadingScale = "small" | "standard" | "large";

export const READING_SCALE_VALUES: Record<ReadingScale, string> = {
  small: "1.0625rem",
  standard: "1.1875rem",
  large: "1.3125rem",
};

const STORAGE_KEY = "wordkeep-reading-scale";
const CHANGE_EVENT = "wordkeep-reading-scale-change";

// Keep the current tab readable even when storage writes are blocked.
let memoryFallback: ReadingScale | null = null;

function read(): ReadingScale {
  if (memoryFallback) return memoryFallback;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "small" || stored === "large" ? stored : "standard";
  } catch {
    return "standard";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function apply(scale: ReadingScale) {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--reading-size", READING_SCALE_VALUES[scale]);
  document.documentElement.dataset.readingScale = scale;
}

export function setReadingScale(scale: ReadingScale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, scale);
    memoryFallback = null;
  } catch {
    memoryFallback = scale;
  }
  apply(scale);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useReadingScale() {
  const scale = useSyncExternalStore(subscribe, read, () => "standard" as ReadingScale);
  useEffect(() => { apply(scale); }, [scale]);
  const setScale = useCallback((next: ReadingScale) => setReadingScale(next), []);
  return { scale, setScale };
}

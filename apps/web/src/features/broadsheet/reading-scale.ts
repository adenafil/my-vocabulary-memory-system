import { useCallback, useEffect, useSyncExternalStore } from "react";

export const READING_SCALES = ["small", "standard", "large"] as const;
export type ReadingScale = (typeof READING_SCALES)[number];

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

// The values live in globals.css, keyed to the root data attribute. Keeping
// them there lets the inline boot script apply the saved size before paint.
function apply(scale: ReadingScale) {
  if (typeof document === "undefined") return;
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

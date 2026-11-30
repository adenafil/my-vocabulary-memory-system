import { useSyncExternalStore } from "react";

export type MobileArticlePattern = "toolbar" | "tabs";

const STORAGE_KEY = "wordkeep-mobile-article-tools";
const CHANGE_EVENT = "wordkeep-mobile-article-tools-change";
const DEFAULT_PATTERN: MobileArticlePattern = "toolbar";

// Private browsing can reject writes. The in-memory value keeps the reader's
// choice working for this tab even when the device cannot store it.
let memoryFallback: MobileArticlePattern | null = null;

function read(): MobileArticlePattern {
  if (memoryFallback) return memoryFallback;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "tabs" ? "tabs" : DEFAULT_PATTERN;
  } catch {
    return DEFAULT_PATTERN;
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

/**
 * Broadsheet on a phone can either replace the bottom tabs with a story
 * toolbar or keep the tabs and put the story tools inline. The choice belongs
 * to the reader, so it lives on this device rather than in the account.
 */
export function setMobileArticlePattern(pattern: MobileArticlePattern) {
  try {
    window.localStorage.setItem(STORAGE_KEY, pattern);
    memoryFallback = null;
  } catch {
    memoryFallback = pattern;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useMobileArticlePattern() {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_PATTERN);
}

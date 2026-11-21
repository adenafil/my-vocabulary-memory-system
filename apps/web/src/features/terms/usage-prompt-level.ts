import { useState } from "react";
import { DEFAULT_USAGE_PROMPT_LEVEL, USAGE_PROMPT_LEVELS, type UsagePromptLevel } from "./usage-prompt";

/** Where the prompt controls remember the CEFR level chosen for new examples. */
export const USAGE_PROMPT_LEVEL_STORAGE_KEY = "wordkeep-usage-prompt-level";

/** Reads the saved example level, falling back to B2 for unknown values. */
export function getStoredUsagePromptLevel(): UsagePromptLevel {
  try {
    if (typeof window === "undefined") return DEFAULT_USAGE_PROMPT_LEVEL;
    const stored = window.localStorage.getItem(USAGE_PROMPT_LEVEL_STORAGE_KEY);
    return USAGE_PROMPT_LEVELS.find(level => level === stored) ?? DEFAULT_USAGE_PROMPT_LEVEL;
  } catch {
    // Blocked storage (private mode, embedded webviews) means the default.
    return DEFAULT_USAGE_PROMPT_LEVEL;
  }
}

/** Remembers the level for the next prompt, shared by review and term detail. */
export function setStoredUsagePromptLevel(level: UsagePromptLevel): void {
  try {
    window.localStorage.setItem(USAGE_PROMPT_LEVEL_STORAGE_KEY, level);
  } catch {
    // The preference just won't survive a reload when storage is blocked.
  }
}

export function useUsagePromptLevel() {
  const [level, setLevel] = useState<UsagePromptLevel>(getStoredUsagePromptLevel);
  const updateLevel = (next: UsagePromptLevel) => {
    setLevel(next);
    setStoredUsagePromptLevel(next);
  };
  return [level, updateLevel] as const;
}

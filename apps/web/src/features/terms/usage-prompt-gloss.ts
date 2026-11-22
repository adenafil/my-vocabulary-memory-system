import {
  DEFAULT_USAGE_GLOSS_MODE,
  USAGE_GLOSS_MODES,
  type UsageGlossMode,
} from "./usage-prompt";

/** Where the prompt controls remember the extra meaning breakdown chosen for new examples. */
export const USAGE_PROMPT_GLOSS_STORAGE_KEY = "wordkeep-usage-prompt-gloss";

/** Reads the saved gloss mode, falling back to off for unknown values. */
export function getStoredUsagePromptGloss(): UsageGlossMode {
  try {
    if (typeof window === "undefined") return DEFAULT_USAGE_GLOSS_MODE;
    const stored = window.localStorage.getItem(USAGE_PROMPT_GLOSS_STORAGE_KEY);
    return USAGE_GLOSS_MODES.find(mode => mode === stored) ?? DEFAULT_USAGE_GLOSS_MODE;
  } catch {
    // Blocked storage (private mode, embedded webviews) means the default.
    return DEFAULT_USAGE_GLOSS_MODE;
  }
}

/** Remembers the gloss mode for the next prompt, shared by review and term detail. */
export function setStoredUsagePromptGloss(mode: UsageGlossMode): void {
  try {
    window.localStorage.setItem(USAGE_PROMPT_GLOSS_STORAGE_KEY, mode);
  } catch {
    // The preference just won't survive a reload when storage is blocked.
  }
}

import { beforeEach, describe, expect, test } from "vitest";
import {
  USAGE_PROMPT_GLOSS_STORAGE_KEY,
  getStoredUsagePromptGloss,
  setStoredUsagePromptGloss,
} from "./usage-prompt-gloss";

describe("usage prompt gloss storage", () => {
  beforeEach(() => window.localStorage.clear());

  test("defaults to no breakdown", () => {
    expect(getStoredUsagePromptGloss()).toBe("off");
  });

  test("remembers the chosen breakdown", () => {
    setStoredUsagePromptGloss("phrases-and-words");

    expect(window.localStorage.getItem(USAGE_PROMPT_GLOSS_STORAGE_KEY)).toBe("phrases-and-words");
    expect(getStoredUsagePromptGloss()).toBe("phrases-and-words");
  });

  test("falls back to no breakdown for an unknown value", () => {
    window.localStorage.setItem(USAGE_PROMPT_GLOSS_STORAGE_KEY, "words-only");

    expect(getStoredUsagePromptGloss()).toBe("off");
  });
});

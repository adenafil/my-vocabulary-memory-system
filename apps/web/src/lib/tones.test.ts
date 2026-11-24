import { describe, expect, test } from "vitest";
import { SEMANTIC_TONES, SESSION_TONES, sessionToneForIndex, TONE_BG } from "./tones";

describe("session tone rotation", () => {
  test("exposes twelve distinct session fills", () => {
    expect(SESSION_TONES).toHaveLength(12);
    expect(new Set(SESSION_TONES).size).toBe(12);
  });

  test("the first twelve cards each get a unique tone", () => {
    const tones = SESSION_TONES.map((_, index) => sessionToneForIndex(index));
    expect(new Set(tones).size).toBe(12);
    expect(tones).toEqual([...SESSION_TONES]);
  });

  test("the thirteenth card wraps back to the first tone", () => {
    expect(sessionToneForIndex(12)).toBe("yellow");
    expect(sessionToneForIndex(13)).toBe("pink");
  });

  test("negative and non-finite indexes wrap safely", () => {
    expect(sessionToneForIndex(-1)).toBe("sand");
    expect(sessionToneForIndex(-12)).toBe("yellow");
    expect(sessionToneForIndex(Number.NaN)).toBe("yellow");
    expect(sessionToneForIndex(Number.POSITIVE_INFINITY)).toBe("yellow");
  });

  test("the semantic rotation stays on the five fixed jobs", () => {
    expect(SEMANTIC_TONES).toEqual(["yellow", "pink", "lime", "cyan", "purple"]);
    for (const tone of SEMANTIC_TONES) expect(TONE_BG[tone]).toBeTruthy();
  });
});

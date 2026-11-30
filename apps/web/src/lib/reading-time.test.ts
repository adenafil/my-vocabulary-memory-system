import { describe, expect, test } from "vitest";
import { estimateReadingMinutes } from "./reading-time";

describe("estimateReadingMinutes", () => {
  test("omits a cue for empty text", () => {
    expect(estimateReadingMinutes("")).toBe(0);
    expect(estimateReadingMinutes("   \n  ")).toBe(0);
  });

  test("never rounds a real article down to zero", () => {
    expect(estimateReadingMinutes("one word")).toBe(1);
  });

  test("uses 220 words per minute by default", () => {
    expect(estimateReadingMinutes(Array.from({ length: 220 }, () => "word").join(" "))).toBe(1);
    expect(estimateReadingMinutes(Array.from({ length: 440 }, () => "word").join(" "))).toBe(2);
  });

  test("accepts a slower pace for spoken reading", () => {
    expect(estimateReadingMinutes(Array.from({ length: 150 }, () => "word").join(" "), 150)).toBe(1);
    expect(estimateReadingMinutes(Array.from({ length: 300 }, () => "word").join(" "), 150)).toBe(2);
  });
});

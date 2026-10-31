import { describe, expect, test } from "bun:test";
import {
  applyCueOffset,
  escapePango,
  normalizeSubtitleText,
  sampleTimeMs,
  wrapSubtitleText,
} from "../../src/modules/video-imports/video-subtitle";

describe("sampleTimeMs", () => {
  test("samples early in short cues without leaving the cue", () => {
    expect(sampleTimeMs(1_000, 1_200)).toBe(1_150);
    expect(sampleTimeMs(1_000, 2_000)).toBe(1_400);
  });

  test("uses a bounded offset for long cues", () => {
    expect(sampleTimeMs(10_000, 15_000)).toBe(11_200);
    expect(sampleTimeMs(10_000, 20_000)).toBe(11_200);
  });

  test("clamps invalid ranges to the cue start", () => {
    expect(sampleTimeMs(5_000, 4_000)).toBe(5_000);
    expect(sampleTimeMs(0, 10)).toBe(0);
  });
});

describe("applyCueOffset", () => {
  test("clamps negative starts, drops empty cues, and rebuilds positions", () => {
    const cues = applyCueOffset([
      { startMs: 1_000, endMs: 2_000, text: "One" },
      { startMs: 2_500, endMs: 3_000, text: "Two" },
      { startMs: 4_000, endMs: 4_000, text: "Empty" },
    ], -1_500);
    expect(cues).toEqual([
      { position: 0, startMs: 0, endMs: 500, text: "One" },
      { position: 1, startMs: 1_000, endMs: 1_500, text: "Two" },
    ]);
  });
});

describe("subtitle text helpers", () => {
  test("normalizes markup, entities, and whitespace", () => {
    expect(normalizeSubtitleText("<i>Hello</i> &amp; <b>welcome</b>\u00a0")).toBe("Hello & welcome");
  });

  test("wraps long lines and caps the line count", () => {
    const lines = wrapSubtitleText(
      "This is a very long subtitle line that should wrap across several lines before it is capped",
      24,
      2,
    );
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.length <= 24)).toBeTrue();
  });

  test("keeps explicit SRT line breaks", () => {
    expect(wrapSubtitleText("First line\nSecond line")).toEqual(["First line", "Second line"]);
  });

  test("escapes Pango markup", () => {
    expect(escapePango("Fish & <chips>")).toBe("Fish &amp; &lt;chips&gt;");
  });
});

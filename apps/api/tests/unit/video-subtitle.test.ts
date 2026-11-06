import { describe, expect, test } from "bun:test";
import {
  applyCueOffset,
  escapePango,
  normalizeSubtitleText,
  sampleTimeMs,
  subtitleCharactersPerLine,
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

describe("subtitleCharactersPerLine", () => {
  test("derives the budget from the text box width instead of a fixed count", () => {
    expect(subtitleCharactersPerLine(1_050, 34)).toBe(65);
    expect(subtitleCharactersPerLine(590, 20)).toBe(62);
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
    expect(lines[1]?.endsWith("…")).toBeTrue();
  });

  test("reflows hard-wrapped source lines so burned text can use the frame width", () => {
    expect(wrapSubtitleText("First line\nSecond line", 42)).toEqual(["First line Second line"]);
  });

  test("keeps dialogue turns on separate lines", () => {
    expect(wrapSubtitleText("- Hello.\n- Hi.", 42)).toEqual(["- Hello.", "- Hi."]);
  });

  test("fits the wide frame caption into two lines", () => {
    const lines = wrapSubtitleText(
      "more. Everyone around you can illuminate\nin you what it is that you do or do not\nwant. And as crappy as it can feel in the",
      65,
    );
    expect(lines).toEqual([
      "more. Everyone around you can illuminate in you what it is that",
      "you do or do not want. And as crappy as it can feel in the",
    ]);
  });

  test("escapes Pango markup", () => {
    expect(escapePango("Fish & <chips>")).toBe("Fish &amp; &lt;chips&gt;");
  });
});

import { describe, expect, test } from "vitest";
import { planSrtFrameCaptures, sampleTimeMsForCue } from "./srt-sample-times";

describe("sampleTimeMsForCue", () => {
  test("samples 40% into the cue with a 250–1200 ms window", () => {
    expect(sampleTimeMsForCue(1_000, 2_000)).toBe(1_400);
    expect(sampleTimeMsForCue(1_000, 10_000)).toBe(2_200);
  });

  test("keeps short cues inside the 50 ms tail guard", () => {
    expect(sampleTimeMsForCue(1_000, 1_200)).toBe(1_150);
    expect(sampleTimeMsForCue(1_000, 1_010)).toBe(1_000);
  });
});

describe("planSrtFrameCaptures", () => {
  test("plans only visible cues after applying the sync offset", () => {
    const srt = [
      "1",
      "00:00:01,000 --> 00:00:02,000",
      "Hello",
      "",
      "2",
      "00:00:03,000 --> 00:00:04,000",
      "<i></i>",
      "",
      "3",
      "00:00:05,000 --> 00:00:06,000",
      "{\\an8}World &amp; more",
      "",
    ].join("\n");

    expect(planSrtFrameCaptures(srt, 250)).toEqual([
      { sampleTimeMs: 1_650, endMs: 2_250 },
      { sampleTimeMs: 5_650, endMs: 6_250 },
    ]);
  });

  test("clamps negative offsets at zero and drops cues that disappear", () => {
    const srt = [
      "1",
      "00:00:01,000 --> 00:00:02,000",
      "Kept",
      "",
      "2",
      "00:00:01,000 --> 00:00:02,000",
      "Gone",
      "",
    ].join("\n");

    expect(planSrtFrameCaptures(srt, -1_500)).toEqual([
      { sampleTimeMs: 250, endMs: 500 },
      { sampleTimeMs: 250, endMs: 500 },
    ]);
    expect(planSrtFrameCaptures(srt, -2_500)).toEqual([]);
  });

  test("drops whitespace-only and markup-only cues after entity decoding", () => {
    const srt = [
      "1",
      "00:00:01,000 --> 00:00:02,000",
      "&nbsp;",
      "",
      "2",
      "00:00:03,000 --> 00:00:04,000",
      "   ",
      "",
      "3",
      "00:00:04,000 --> 00:00:05,000",
      "&lt;br&gt;",
      "",
      "4",
      "00:00:05,000 --> 00:00:06,000",
      "Real",
      "",
    ].join("\r\n");

    expect(planSrtFrameCaptures(srt, 0)).toEqual([
      { sampleTimeMs: 5_400, endMs: 6_000 },
    ]);
  });

  test("returns an empty plan for malformed or empty input", () => {
    expect(planSrtFrameCaptures("", 0)).toEqual([]);
    expect(planSrtFrameCaptures("not an srt", 0)).toEqual([]);
    expect(planSrtFrameCaptures(
      "1\n00:00:05,000 --> 00:00:04,000\nBackwards\n",
      0,
    )).toEqual([]);
  });
});

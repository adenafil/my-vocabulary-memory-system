import { describe, expect, test } from "vitest";
import { parseSrtTimestamp, summarizeSrt } from "./srt-summary";

describe("summarizeSrt", () => {
  test("counts cues and finds the first and last start", () => {
    const content = [
      "1",
      "00:00:01,000 --> 00:00:03,000",
      "Hello <i>world</i>",
      "",
      "2",
      "00:00:05,500 --> 00:00:07,000",
      "{\\an8}Second cue",
      "continues here",
    ].join("\n");

    expect(summarizeSrt(content)).toEqual({
      cueCount: 2,
      firstStartMs: 1_000,
      lastStartMs: 5_500,
    });
  });

  test("tolerates a BOM, Windows line endings, and hour-less timestamps", () => {
    const content = "\uFEFF1\r\n01:02,000 --> 01:04,500\r\nA cue\r\n\r\n";

    expect(summarizeSrt(content)).toEqual({
      cueCount: 1,
      firstStartMs: 62_000,
      lastStartMs: 62_000,
    });
  });

  test("skips blocks without timestamps, empty text, and reversed ranges", () => {
    const content = [
      "This is not a cue",
      "",
      "1",
      "00:00:10,000 --> 00:00:12,000",
      "<i></i>",
      "",
      "2",
      "00:00:20,000 --> 00:00:18,000",
      "Reversed",
      "",
      "3",
      "00:00:30,000 --> 00:00:31,000",
      "Real cue",
    ].join("\n");

    expect(summarizeSrt(content)).toEqual({
      cueCount: 1,
      firstStartMs: 30_000,
      lastStartMs: 30_000,
    });
  });

  test("returns an empty summary for an empty file", () => {
    expect(summarizeSrt("")).toEqual({ cueCount: 0, firstStartMs: null, lastStartMs: null });
  });
});

describe("parseSrtTimestamp", () => {
  test("parses comma and dot fractions", () => {
    expect(parseSrtTimestamp("01:02:03,450")).toBe(3_723_450);
    expect(parseSrtTimestamp("1:02:03.4")).toBe(3_723_400);
  });

  test("rejects malformed values", () => {
    expect(parseSrtTimestamp("not a time")).toBeNull();
    expect(parseSrtTimestamp("00:99:99,999")).toBe(6_039_999);
    expect(parseSrtTimestamp("00:60:60,000")).toBe(3_660_000);
  });
});

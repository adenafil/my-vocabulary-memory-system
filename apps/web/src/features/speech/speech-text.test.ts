import { describe, expect, test } from "vitest";
import { plainSpeechChunk, splitPassageForSpeechChunks } from "./passage-speech";
import { joinSpokenParts, mapChunkRange, splitSpeechWords, toSegmentRange, wordIndexFromBoundary, wordRangeFromBoundary } from "./speech-text";

describe("speech text mapping", () => {
  test("splits words with original character offsets", () => {
    expect(splitSpeechWords("  One, two\nthree. ")).toEqual([
      { text: "One,", start: 2, end: 6 },
      { text: "two", start: 7, end: 10 },
      { text: "three.", start: 11, end: 17 },
    ]);
  });

  test("turns a boundary character index into the containing word", () => {
    const text = "One, two three.";
    expect(wordRangeFromBoundary(text, 5)).toEqual({ start: 5, end: 8 });
    expect(wordRangeFromBoundary(text, 100)).toBeNull();
    expect(wordRangeFromBoundary(text, Number.NaN)).toBeNull();

    const words = splitSpeechWords(text);
    expect(wordIndexFromBoundary(text, words, 0)).toBe(0);
    expect(wordIndexFromBoundary(text, words, 5)).toBe(1);
    expect(wordIndexFromBoundary(text, words, 9)).toBe(2);
    expect(wordIndexFromBoundary(text, words, 999)).toBe(-1);
  });

  test("maps a chunk range through inserted joining spaces", () => {
    const [chunk] = splitPassageForSpeechChunks("Hello.\n\nWorld.");
    expect(chunk?.text).toBe("Hello. World.");
    expect(mapChunkRange(chunk!, 7, 13)).toEqual({ start: 8, end: 14 });
    expect(mapChunkRange(chunk!, 6, 7)).toBeNull();
  });

  test("maps identity offsets for plain chunks", () => {
    const chunk = plainSpeechChunk("The rain stopped.");
    expect(mapChunkRange(chunk, 4, 8)).toEqual({ start: 4, end: 8 });
  });

  test("cuts a spoken range to the visible segment that contains it", () => {
    expect(toSegmentRange({ start: 10, end: 15 }, 12, 8)).toEqual({ start: 0, end: 3 });
    expect(toSegmentRange({ start: 0, end: 5 }, 12, 8)).toBeNull();
    expect(toSegmentRange(null, 12, 8)).toBeNull();
  });

  test("joins non-empty spoken parts with a sentence gap and reports offsets", () => {
    expect(joinSpokenParts(["First part", null, "phrasal verb"])).toEqual({
      text: "First part. phrasal verb",
      parts: [
        { text: "First part", start: 0 },
        null,
        { text: "phrasal verb", start: 12 },
      ],
    });
    expect(joinSpokenParts(["", "  ", null])).toEqual({ text: "", parts: [null, null, null] });
  });
});

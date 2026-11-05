import { describe, expect, test } from "bun:test";
import { appendSourceNotes, formatMergeRange, mergeFrameContexts } from "../../src/modules/captures/capture-merge";

describe("mergeFrameContexts", () => {
  test("orders cues by position and removes rolling-caption overlap", () => {
    const merged = mergeFrameContexts([
      { position: 3, cueText: "fox jumps over", contextText: "fox jumps over the lazy dog" },
      { position: 1, cueText: "The quick brown", contextText: "The quick brown" },
      { position: 2, cueText: "brown fox jumps", contextText: null },
    ]);

    expect(merged).toBe("The quick brown fox jumps over the lazy dog");
  });

  test("falls back to the cue text and drops a frame already in the passage", () => {
    const merged = mergeFrameContexts([
      { position: 1, cueText: "alpha beta", contextText: null },
      { position: 2, cueText: "gamma delta", contextText: "" },
      { position: 3, cueText: "alpha beta gamma delta", contextText: "alpha beta gamma delta" },
    ]);

    expect(merged).toBe("alpha beta gamma delta");
  });

  test("keeps personal context edits instead of replacing them with cue text", () => {
    const merged = mergeFrameContexts([
      { position: 1, cueText: "the lesson starts", contextText: "A short note about the lesson." },
      { position: 2, cueText: "the lesson ends", contextText: "Second thought." },
    ]);

    expect(merged).toBe("A short note about the lesson. Second thought.");
  });

  test("returns an empty passage when every frame is blank", () => {
    expect(mergeFrameContexts([
      { position: 1, cueText: "  ", contextText: null },
      { position: 2, cueText: "", contextText: " " },
    ])).toBe("");
  });
});

describe("merge timestamp labels", () => {
  test("formats a union range as zero-padded clock times", () => {
    expect(formatMergeRange(3_723_000, 3_725_000)).toBe("01:02:03–01:02:05");
    expect(formatMergeRange(0, 999)).toBe("00:00:00–00:00:00");
  });
});

describe("appendSourceNotes", () => {
  test("labels each source note and leaves the target note untouched", () => {
    expect(appendSourceNotes("My own note", [
      { startMs: 5_000, endMs: 8_000, text: "First source note" },
      { startMs: 9_000, endMs: 12_000, text: "Second source note" },
    ])).toBe("My own note\n\n[00:00:05–00:00:08] First source note\n\n[00:00:09–00:00:12] Second source note");
  });

  test("uses the label alone when the target has no note", () => {
    expect(appendSourceNotes(null, [
      { startMs: 1_000, endMs: 2_000, text: "Source note" },
    ])).toBe("[00:00:01–00:00:02] Source note");
  });

  test("skips blank notes and content that is already present", () => {
    expect(appendSourceNotes("Already saved note", [
      { startMs: 1_000, endMs: 2_000, text: "  " },
      { startMs: 3_000, endMs: 4_000, text: "Already saved note" },
    ])).toBe("Already saved note");
  });

  test("returns null when there is nothing to keep", () => {
    expect(appendSourceNotes("  ", [
      { startMs: 1_000, endMs: 2_000, text: null },
    ])).toBeNull();
  });
});

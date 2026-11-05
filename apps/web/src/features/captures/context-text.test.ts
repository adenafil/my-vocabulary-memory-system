import { describe, expect, test } from "vitest";
import { contextContainsCue, cueLooksUnfinished, mergeOcrContext, stitchCueContext } from "./context-text";

describe("mergeOcrContext", () => {
  test("fills an empty context", () => {
    expect(mergeOcrContext("", "  Isn't that swell?  ")).toEqual({
      value: "Isn't that swell?",
      action: "fill",
    });
  });

  test("appends below existing context", () => {
    expect(mergeOcrContext("Towel and robe upstairs.", "Go.")).toEqual({
      value: "Towel and robe upstairs.\nGo.",
      action: "append",
    });
  });

  test("does not duplicate an exact repeat", () => {
    expect(mergeOcrContext("Isn't that swell?", "  Isn't that swell? ")).toEqual({
      value: "Isn't that swell?",
      action: "unchanged",
    });
  });

  test("treats different whitespace as the same extraction", () => {
    expect(mergeOcrContext("Isn't   that\nswell?", "Isn't that swell?")).toEqual({
      value: "Isn't   that\nswell?",
      action: "unchanged",
    });
  });

  test("keeps the draft unchanged when the extraction is blank", () => {
    expect(mergeOcrContext("Existing context.", "   ")).toEqual({
      value: "Existing context.",
      action: "unchanged",
    });
  });
});

describe("stitchCueContext", () => {
  test("fills an empty Context", () => {
    expect(stitchCueContext("", "  in, I'm buying a house.  ", "next")).toEqual({
      value: "in, I'm buying a house.",
      action: "fill",
    });
  });

  test("appends the next cue with a space", () => {
    expect(stitchCueContext("money kicks", "in, I'm buying a house.", "next")).toEqual({
      value: "money kicks in, I'm buying a house.",
      action: "append",
    });
  });

  test("prepends the previous cue with a space", () => {
    expect(stitchCueContext("kicks in, I'm buying a house.", "telling you just how much money", "previous")).toEqual({
      value: "telling you just how much money kicks in, I'm buying a house.",
      action: "prepend",
    });
  });

  test("drops overlapping words from a rolling next cue", () => {
    expect(stitchCueContext("telling you just how much money kicks", "money kicks in, I'm buying a house.", "next")).toEqual({
      value: "telling you just how much money kicks in, I'm buying a house.",
      action: "append",
    });
  });

  test("keeps existing line breaks when appending", () => {
    expect(stitchCueContext("First line.\nSecond line.", "Next cue.", "next")).toEqual({
      value: "First line.\nSecond line. Next cue.",
      action: "append",
    });
  });

  test("drops overlapping words from a rolling previous cue", () => {
    expect(stitchCueContext("kicks in, I'm buying a house.", "telling you just how much money kicks", "previous")).toEqual({
      value: "telling you just how much money kicks in, I'm buying a house.",
      action: "prepend",
    });
  });

  test("keeps a capitalised single-word repeat as a new sentence", () => {
    expect(stitchCueContext("I have no money", "Money is important.", "next")).toEqual({
      value: "I have no money Money is important.",
      action: "append",
    });
  });

  test("does not add a cue that is already in the Context", () => {
    expect(stitchCueContext("money kicks in, I'm buying a house.", "money kicks in, I'm buying a house.", "next")).toEqual({
      value: "money kicks in, I'm buying a house.",
      action: "unchanged",
    });
  });

  test("does not add a cue already contained in a longer Context", () => {
    expect(stitchCueContext("They keep telling you how much money kicks in.", "how much money", "previous")).toEqual({
      value: "They keep telling you how much money kicks in.",
      action: "unchanged",
    });
  });

  test("ignores case and punctuation when checking for a duplicate", () => {
    expect(stitchCueContext("Money kicks in.", "money kicks in", "next")).toEqual({
      value: "Money kicks in.",
      action: "unchanged",
    });
  });

  test("leaves the draft alone when the cue is blank", () => {
    expect(stitchCueContext("Existing context.", "   ", "previous")).toEqual({
      value: "Existing context.",
      action: "unchanged",
    });
  });
});

describe("contextContainsCue", () => {
  test("matches words regardless of case, punctuation, and whitespace", () => {
    expect(contextContainsCue("They keep saying money   kicks in.", "Money kicks in")).toBe(true);
  });

  test("does not match a partial phrase", () => {
    expect(contextContainsCue("They keep saying money.", "money kicks in")).toBe(false);
  });

  test("reports false for an empty cue", () => {
    expect(contextContainsCue("Existing context.", "   ")).toBe(false);
  });
});

describe("cueLooksUnfinished", () => {
  test("flags cues without terminal punctuation", () => {
    expect(cueLooksUnfinished("just how much money kicks")).toBe(true);
  });

  test("accepts terminal punctuation, including trailing quotes", () => {
    expect(cueLooksUnfinished("I'm buying a house.")).toBe(false);
    expect(cueLooksUnfinished("Are you sure?!")).toBe(false);
    expect(cueLooksUnfinished("She said \"done.\"")).toBe(false);
    expect(cueLooksUnfinished("right here…")).toBe(false);
  });

  test("ignores an empty draft", () => {
    expect(cueLooksUnfinished("   ")).toBe(false);
  });
});

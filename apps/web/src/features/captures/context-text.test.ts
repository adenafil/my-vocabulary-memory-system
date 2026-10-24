import { describe, expect, test } from "vitest";
import { mergeOcrContext } from "./context-text";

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

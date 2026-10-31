import { describe, expect, test } from "vitest";
import { MAX_CARD_CHARS, splitTextIntoCaptures } from "./text-split";

const synopsis = "In the wake of her mother’s tragic death, French teenager Junie transfers to a different high school. Though Junie lives mostly inside her own head, her beauty and stoicism win her the attention of the entire male student population. Junie begins dating the gentle Otto Cleves, but finds herself intensely drawn to her youthful Italian language teacher, Nemours. When Nemours begins to reciprocate, serious complications ensue.";

describe("splitTextIntoCaptures", () => {
  test("splits a synopsis into sentences", () => {
    expect(splitTextIntoCaptures(synopsis, "sentence")).toEqual([
      "In the wake of her mother’s tragic death, French teenager Junie transfers to a different high school.",
      "Though Junie lives mostly inside her own head, her beauty and stoicism win her the attention of the entire male student population.",
      "Junie begins dating the gentle Otto Cleves, but finds herself intensely drawn to her youthful Italian language teacher, Nemours.",
      "When Nemours begins to reciprocate, serious complications ensue.",
    ]);
  });

  test("returns nothing for blank input", () => {
    expect(splitTextIntoCaptures("  \r\n\t ", "sentence")).toEqual([]);
  });

  test("keeps paragraph blocks whole in paragraph mode", () => {
    const page = "First paragraph line one.\nLine two stays with it.\n\nSecond paragraph starts here.\nAnd finishes here.";

    expect(splitTextIntoCaptures(page, "paragraph")).toEqual([
      "First paragraph line one. Line two stays with it.",
      "Second paragraph starts here. And finishes here.",
    ]);
  });

  test("does not split abbreviations or decimals", () => {
    expect(splitTextIntoCaptures("Dr. Smith arrived at 3.5 p.m. He sat down.", "sentence")).toEqual([
      "Dr. Smith arrived at 3.5 p.m.",
      "He sat down.",
    ]);
  });

  test("keeps quoted dialogue attached to its sentence", () => {
    expect(splitTextIntoCaptures("“Stop,” she said. He left.", "sentence")).toEqual([
      "“Stop,” she said.",
      "He left.",
    ]);
  });

  test("repairs hard-wrapped prose before splitting", () => {
    const page = "In the wake of her mother’s\n tragic death, she moved.\n\nA new city waited.";

    expect(splitTextIntoCaptures(page, "sentence")).toEqual([
      "In the wake of her mother’s tragic death, she moved.",
      "A new city waited.",
    ]);
  });

  test("keeps every card under the character limit", () => {
    const page = Array.from({ length: 120 }, (_, index) => `Sentence number ${index} has a few ordinary words.`).join(" ");
    const chunks = splitTextIntoCaptures(page, "sentence");

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(chunk => chunk.length <= MAX_CARD_CHARS)).toBe(true);
    expect(chunks.join(" ")).toContain("Sentence number 119 has a few ordinary words.");
  });

  test("hard-splits a single very long word", () => {
    const chunks = splitTextIntoCaptures("x".repeat(25_000), "sentence");

    expect(chunks.length).toBe(3);
    expect(chunks.every(chunk => chunk.length <= MAX_CARD_CHARS)).toBe(true);
  });

  test("never returns an empty chunk", () => {
    expect(splitTextIntoCaptures("Hello.\n\n\n\nWorld.", "sentence").every(chunk => chunk.trim().length > 0)).toBe(true);
  });
});

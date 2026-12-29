import { describe, expect, test } from "vitest";
import { MAX_VOCABULARY_ITEMS, MAX_VOCABULARY_ITEM_LENGTH, MAX_VOCABULARY_SUGGESTIONS, captureSourceText, mergeVocabularyItems, parseVocabularyItems, splitVocabularyHighlights, suggestVocabularyItems, suggestVocabularyMatches } from "./vocabulary-focus";

describe("parseVocabularyItems", () => {
  test("splits lines, commas, and semicolons, then trims list markers", () => {
    expect(parseVocabularyItems(" set aside\n- keep up, loaf of bread; - resonate with ")).toEqual([
      "set aside",
      "keep up",
      "loaf of bread",
      "resonate with",
    ]);
  });

  test("drops duplicates case-insensitively and caps the list", () => {
    const input = Array.from({ length: MAX_VOCABULARY_ITEMS + 5 }, (_, index) => `word ${index}`).join("\n");
    expect(parseVocabularyItems(`${input}\nWORD 0`)).toHaveLength(MAX_VOCABULARY_ITEMS);
    expect(parseVocabularyItems("set aside, SET ASIDE, Set Aside")).toEqual(["set aside"]);
  });

  test("limits each item's length", () => {
    const [item] = parseVocabularyItems("a".repeat(MAX_VOCABULARY_ITEM_LENGTH + 20));
    expect(item).toHaveLength(MAX_VOCABULARY_ITEM_LENGTH);
  });

  test("returns an empty list for blank input", () => {
    expect(parseVocabularyItems("  , \n ; ")).toEqual([]);
  });
});

describe("mergeVocabularyItems", () => {
  test("adds new items without duplicates and preserves the existing order", () => {
    expect(mergeVocabularyItems(["set aside"], ["SET ASIDE", "keep up"])).toEqual(["set aside", "keep up"]);
  });

  test("stops at the item cap", () => {
    const current = Array.from({ length: MAX_VOCABULARY_ITEMS - 1 }, (_, index) => `word ${index}`);
    const merged = mergeVocabularyItems(current, ["last", "overflow"]);
    expect(merged).toHaveLength(MAX_VOCABULARY_ITEMS);
    expect(merged.at(-1)).toBe("last");
  });
});

describe("suggestVocabularyItems", () => {
  test("surfaces content words by frequency and hides function words", () => {
    expect(suggestVocabularyItems("Towel and robe upstairs. Towel, robe. Go.")).toEqual(["towel", "robe", "upstairs"]);
  });

  test("returns nothing when there is no text", () => {
    expect(suggestVocabularyItems(null)).toEqual([]);
    expect(suggestVocabularyItems("   ")).toEqual([]);
  });

  test("keeps contractions and fillers out of the suggestions", () => {
    expect(suggestVocabularyItems("It's not that swell, isn't it?")).toEqual(["swell"]);
    expect(suggestVocabularyItems("Oh, yeah, sure.")).toEqual(["sure"]);
  });

  test("caps suggestions", () => {
    const text = "alpha bravo charlie delta echo foxtrot golf hotel india juliet";
    expect(suggestVocabularyItems(text, 5)).toHaveLength(5);
  });
});

describe("suggestVocabularyMatches", () => {
  test("shows the top source words for an empty query", () => {
    expect(suggestVocabularyMatches("Towel and robe upstairs. Towel, robe. Go.", "")).toEqual(["towel", "robe", "upstairs"]);
    expect(suggestVocabularyMatches("Towel and robe upstairs.", "   ")).toEqual(["towel", "robe", "upstairs"]);
  });

  test("searches the complete source text beyond the default top words", () => {
    const frequent = Array.from({ length: 12 }, (_, index) => `common${String.fromCharCode(97 + index)}`).join(" ");
    const source = `${frequent}. She decided to zephyr quietly.`;

    expect(suggestVocabularyMatches(source, "")).not.toContain("zephyr");
    expect(suggestVocabularyMatches(source, "zeph")[0]).toBe("zephyr");
    expect(suggestVocabularyMatches(source, "zeph")).toContain("zephyr quietly");
    expect(suggestVocabularyMatches(source, "deci")[0]).toBe("decided");
  });

  test("matches contiguous source phrases without crossing punctuation", () => {
    const source = "She kept up and set aside the loaf of bread. Robe. Upstairs.";
    const phraseMatches = suggestVocabularyMatches(source, "loaf");

    expect(phraseMatches).toEqual(expect.arrayContaining(["loaf", "loaf of bread"]));
    expect(phraseMatches.indexOf("loaf")).toBeLessThan(phraseMatches.indexOf("loaf of bread"));
    expect(suggestVocabularyMatches(source, "kept")).toEqual(expect.arrayContaining(["kept", "kept up"]));
    expect(suggestVocabularyMatches(source, "aside")).toEqual(expect.arrayContaining(["aside", "set aside"]));
    expect(suggestVocabularyMatches("Robe. Upstairs.", "robe")).toEqual(["robe"]);
  });

  test("ranks prefix matches before other source matches, then by frequency and source order", () => {
    const source = "Heart. Start. Art. Heart. Heart.";
    expect(suggestVocabularyMatches(source, "ar", { limit: 10 })).toEqual(expect.arrayContaining(["art", "heart", "start"]));
    const ranked = suggestVocabularyMatches(source, "ar", { limit: 10 });
    expect(ranked.indexOf("art")).toBeLessThan(ranked.indexOf("heart"));
    expect(ranked.indexOf("heart")).toBeLessThan(ranked.indexOf("start"));

    const sameFrequency = "Robe. Towel and robe.";
    const matches = suggestVocabularyMatches(sameFrequency, "robe", { limit: 10 });
    expect(matches.indexOf("robe")).toBeLessThan(matches.indexOf("towel and robe"));
  });

  test("excludes selected items case-insensitively and bounds the list", () => {
    const source = "Towel and robe upstairs. Towel, robe. Go.";
    expect(suggestVocabularyMatches(source, "", { exclude: ["Towel", "ROBE"] })).toEqual(["upstairs"]);
    expect(suggestVocabularyMatches(source, "robe", { exclude: ["ROBE"] })).not.toContain("robe");
    expect(suggestVocabularyMatches(source, "towel and robe", { exclude: ["towel and robe", "towel and robe upstairs"] })).toEqual([]);

    const many = Array.from({ length: 20 }, (_, index) => `word${String.fromCharCode(97 + index)}`).join(" ");
    expect(suggestVocabularyMatches(many, "")).toHaveLength(MAX_VOCABULARY_SUGGESTIONS);
    expect(suggestVocabularyMatches(many, "", { limit: 3 })).toHaveLength(3);
  });

  test("returns no matches for a query that does not occur in the source", () => {
    expect(suggestVocabularyMatches("Towel and robe upstairs.", "zzz")).toEqual([]);
    expect(suggestVocabularyMatches(null, "towel")).toEqual([]);
  });
});

describe("splitVocabularyHighlights", () => {
  const highlighted = (source: string, items: string[]) => splitVocabularyHighlights(source, items)
    .filter(segment => segment.item !== null)
    .map(segment => segment.text);

  test("highlights every whole-word occurrence case-insensitively and keeps the source text intact", () => {
    const source = "Reassess the plan. The team will reassess daily.";
    const segments = splitVocabularyHighlights(source, ["reassess"]);
    expect(segments.map(segment => segment.text).join("")).toBe(source);
    expect(highlighted(source, ["reassess"])).toEqual(["Reassess", "reassess"]);
  });

  test("does not highlight partial words", () => {
    expect(highlighted("A vast overhaul, vastly different.", ["vast", "overhaul"])).toEqual(["vast", "overhaul"]);
  });

  test("matches phrases across whitespace and treats straight and curly apostrophes the same", () => {
    expect(highlighted("They hit\nthe scene. Don’t stop; don't go.", ["hit the scene", "don't"])).toEqual(["hit\nthe scene", "Don’t", "don't"]);
  });

  test("resolves overlapping selections in favor of the earlier, longer match", () => {
    expect(highlighted("They hit the scene.", ["hit the scene", "scene", "hit the"])).toEqual(["hit the scene"]);
  });

  test("leaves unmatched and blank selections alone", () => {
    expect(splitVocabularyHighlights("Towel and robe upstairs.", ["zephyr", "  "])).toEqual([
      { text: "Towel and robe upstairs.", item: null },
    ]);
    expect(splitVocabularyHighlights(null, ["towel"])).toEqual([]);
    expect(splitVocabularyHighlights("", ["towel"])).toEqual([]);
  });
});

describe("captureSourceText", () => {
  test("uses the saved passage for text captures", () => {
    expect(captureSourceText({ kind: "text", textContent: "Saved passage.", contextText: "Context note." })).toBe("Saved passage.");
  });

  test("uses Context for image and moment captures", () => {
    expect(captureSourceText({ kind: "image", textContent: null, contextText: "Towel and robe upstairs." })).toBe("Towel and robe upstairs.");
    expect(captureSourceText({ kind: "moment", textContent: null, contextText: "Isn't that swell?" })).toBe("Isn't that swell?");
  });

  test("uses the saved page text for PDF captures without Context", () => {
    expect(captureSourceText({
      kind: "image",
      textContent: null,
      contextText: "   ",
      pdfPageText: "A page worth reading slowly.",
    })).toBe("A page worth reading slowly.");
    expect(captureSourceText({
      kind: "image",
      textContent: null,
      contextText: "Saved context wins.",
      pdfPageText: "Page text.",
    })).toBe("Saved context wins.");
  });

  test("returns null for blank text", () => {
    expect(captureSourceText({ kind: "image", textContent: null, contextText: "   " })).toBeNull();
  });
});

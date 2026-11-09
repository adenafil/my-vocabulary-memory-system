import { describe, expect, test } from "vitest";
import { MAX_VOCABULARY_ITEMS, MAX_VOCABULARY_ITEM_LENGTH, captureSourceText, mergeVocabularyItems, parseVocabularyItems, suggestVocabularyItems } from "./vocabulary-focus";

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

describe("captureSourceText", () => {
  test("uses the saved passage for text captures", () => {
    expect(captureSourceText({ kind: "text", textContent: "Saved passage.", contextText: "Context note." })).toBe("Saved passage.");
  });

  test("uses Context for image and moment captures", () => {
    expect(captureSourceText({ kind: "image", textContent: null, contextText: "Towel and robe upstairs." })).toBe("Towel and robe upstairs.");
    expect(captureSourceText({ kind: "moment", textContent: null, contextText: "Isn't that swell?" })).toBe("Isn't that swell?");
  });

  test("returns null for blank text", () => {
    expect(captureSourceText({ kind: "image", textContent: null, contextText: "   " })).toBeNull();
  });
});

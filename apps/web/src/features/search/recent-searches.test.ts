import { afterEach, describe, expect, test } from "vitest";
import { getRecentSearches, rememberSearch } from "./recent-searches";

afterEach(() => {
  window.localStorage.clear();
});

describe("recent searches", () => {
  test("keeps the newest query first and ignores case-only repeats", () => {
    rememberSearch("Shameless");
    rememberSearch("lexicon");
    rememberSearch("shameless");

    expect(getRecentSearches()).toEqual(["shameless", "lexicon"]);
  });

  test("trims the list to five entries", () => {
    for (const query of ["one", "two", "three", "four", "five", "six"]) rememberSearch(query);

    expect(getRecentSearches()).toEqual(["six", "five", "four", "three", "two"]);
  });

  test("ignores blank queries and survives malformed storage", () => {
    rememberSearch("   ");
    expect(getRecentSearches()).toEqual([]);

    window.localStorage.setItem("wordkeep-recent-searches", "not json");
    expect(getRecentSearches()).toEqual([]);
  });
});

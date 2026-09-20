import { describe, expect, test } from "vitest";
import { uniqueCaptures } from "./capture-api";

describe("uniqueCaptures", () => {
  test("collapses a repeated row while keeping first-seen order", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "b" }, { id: "c" }];
    expect(uniqueCaptures(items).map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("returns an empty array untouched", () => {
    expect(uniqueCaptures([])).toEqual([]);
  });
});

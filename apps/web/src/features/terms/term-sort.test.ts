import { describe, expect, test } from "vitest";
import { buildTermsSortParams, createShuffleSeed, parseTermsSort } from "./term-sort";

describe("term-sort", () => {
  test("parses known sorts and falls back to frequent", () => {
    expect(parseTermsSort("random")).toBe("random");
    expect(parseTermsSort("recent")).toBe("recent");
    expect(parseTermsSort("alpha")).toBe("alpha");
    expect(parseTermsSort("frequent")).toBe("frequent");
    expect(parseTermsSort(null)).toBe("frequent");
    expect(parseTermsSort("sideways")).toBe("frequent");
  });

  test("creates compact non-empty seeds", () => {
    const first = createShuffleSeed();
    const second = createShuffleSeed();
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(12);
    expect(first === second).toBe(false);
  });

  test("keeps the encounter search query when changing sort", () => {
    const next = buildTermsSortParams(new URLSearchParams({ q: "shell" }), "alpha");
    expect(next.get("q")).toBe("shell");
    expect(next.get("sort")).toBe("alpha");
    expect(next.get("seed")).toBeNull();
  });

  test("assigns a seed when switching to random and clears it when leaving", () => {
    const random = buildTermsSortParams(new URLSearchParams({ q: "shell" }), "random", "seed-one");
    expect(random.get("q")).toBe("shell");
    expect(random.get("sort")).toBe("random");
    expect(random.get("seed")).toBe("seed-one");

    const back = buildTermsSortParams(random, "frequent");
    expect(back.get("q")).toBe("shell");
    expect(back.get("sort")).toBeNull();
    expect(back.get("seed")).toBeNull();
  });
});

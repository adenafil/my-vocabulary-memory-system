import { describe, expect, test } from "vitest";
import { SESSION_SYNOPSIS_MIN_LENGTH, sessionSourceParts } from "./session-display";

describe("session source presentation", () => {
  test("prefers the session name and drops a duplicated source title", () => {
    const source = sessionSourceParts({
      name: "  The Beautiful Person (2008) ",
      sourceType: "Movie",
      sourceTitle: "the beautiful person (2008)",
      sourceDetail: "2008",
    });

    expect(source.heading).toBe("The Beautiful Person (2008)");
    expect(source.sourceTitle).toBeNull();
    expect(source.detail).toBe("2008");
    expect(source.synopsis).toBeNull();
  });

  test("keeps a distinct source title in the metadata", () => {
    const source = sessionSourceParts({
      name: "Shameless night",
      sourceType: "Series",
      sourceTitle: "Shameless",
      sourceDetail: "S01E02",
    });

    expect(source.sourceTitle).toBe("Shameless");
    expect(source.detail).toBe("S01E02");
  });

  test("falls back to the source title when the session has no name", () => {
    const source = sessionSourceParts({
      name: " ",
      sourceType: "Book",
      sourceTitle: "Atomic Habits",
      sourceDetail: null,
    });

    expect(source.heading).toBe("Atomic Habits");
    expect(source.sourceTitle).toBeNull();
  });

  test("treats a long source detail as a synopsis instead of a label", () => {
    const synopsis = "In the wake of her mother's tragic death, French teenager Junie transfers to a different high school.";
    expect(synopsis.length).toBeGreaterThanOrEqual(SESSION_SYNOPSIS_MIN_LENGTH);

    const source = sessionSourceParts({
      name: "The Beautiful Person (2008)",
      sourceType: "Movie",
      sourceTitle: "The Beautiful Person (2008)",
      sourceDetail: synopsis,
    });

    expect(source.detail).toBeNull();
    expect(source.synopsis).toBe(synopsis);
  });
});

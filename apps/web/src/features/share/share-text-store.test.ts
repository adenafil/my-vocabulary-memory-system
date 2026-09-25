import { describe, expect, test } from "vitest";
import { buildSharedTextInput, validateSharedTextInput } from "./share-text-store";

describe("buildSharedTextInput", () => {
  test("maps plain text with title and url", () => {
    expect(buildSharedTextInput({ title: "Hello", text: "extravaganza", url: "https://example.com/a" })).toMatchObject({
      textContent: "extravaganza",
      sourceTitle: "Hello",
      sourceUrl: "https://example.com/a",
      sourceType: "shared",
    });
  });

  test("maps url-only shares to text and source url", () => {
    expect(buildSharedTextInput({ title: "News", text: "", url: "https://example.com/match" })).toMatchObject({
      textContent: "https://example.com/match",
      sourceTitle: "News",
      sourceUrl: "https://example.com/match",
    });
  });

  test("maps title-only shares to text without duplicating source title", () => {
    expect(buildSharedTextInput({ title: "Solo title", text: "  ", url: "" })).toMatchObject({
      textContent: "Solo title",
      sourceTitle: null,
      sourceUrl: null,
    });
  });

  test("returns null for empty shares", () => {
    expect(buildSharedTextInput({ title: "  ", text: "", url: "" })).toBeNull();
  });

  test("keeps text intact when a separate url is present", () => {
    const input = buildSharedTextInput({ title: "", text: "see https://example.com/inline", url: "https://example.com/separate" })!;
    expect(input.textContent).toBe("see https://example.com/inline");
    expect(input.sourceUrl).toBe("https://example.com/separate");
  });

  test("drops invalid urls from sourceUrl but keeps them as text", () => {
    const input = buildSharedTextInput({ title: "", text: "", url: "not-a-url" })!;
    expect(input.textContent).toBe("not-a-url");
    expect(input.sourceUrl).toBeNull();
  });
});

describe("validateSharedTextInput", () => {
  test("rejects empty and over-long text", () => {
    expect(validateSharedTextInput({ textContent: "   ", sourceType: "shared", sourceTitle: null, sourceUrl: null })).toMatch(/empty/i);
    expect(validateSharedTextInput({ textContent: "a".repeat(10_001), sourceType: "shared", sourceTitle: null, sourceUrl: null })).toMatch(/10,000/);
  });

  test("accepts a valid share", () => {
    expect(validateSharedTextInput({ textContent: "hello", sourceType: "shared", sourceTitle: "t", sourceUrl: "https://example.com" })).toBeNull();
  });
});

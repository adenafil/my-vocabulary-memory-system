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

  test("moves an Android share link off its own line out of the selected text", () => {
    const input = buildSharedTextInput({
      title: "Indonesia wildfire haze spreading to surrounding countries",
      text: '"Indonesia wildfire haze spreading to surrounding countries"\nhttps://www3.nhk.or.jp/nhkworld/news/20261018de61124/',
      url: "",
    })!;
    expect(input.textContent).toBe('"Indonesia wildfire haze spreading to surrounding countries"');
    expect(input.sourceTitle).toBe("Indonesia wildfire haze spreading to surrounding countries");
    expect(input.sourceUrl).toBe("https://www3.nhk.or.jp/nhkworld/news/20261018de61124/");
  });

  test("moves a link appended to the end of the text out of the body", () => {
    const input = buildSharedTextInput({ title: "", text: "The quick brown fox jumps. https://example.com/article?utm=1", url: "" })!;
    expect(input.textContent).toBe("The quick brown fox jumps.");
    expect(input.sourceUrl).toBe("https://example.com/article?utm=1");
  });

  test("keeps metadata after a standalone link line", () => {
    const input = buildSharedTextInput({ title: "", text: "Selected passage\nhttps://example.com/article\nSunday, Oct. 2018", url: "" })!;
    expect(input.textContent).toBe("Selected passage\nSunday, Oct. 2018");
    expect(input.sourceUrl).toBe("https://example.com/article");
  });

  test("keeps inline links inside selected prose", () => {
    const input = buildSharedTextInput({ title: "", text: "Read https://example.com/article before class", url: "" })!;
    expect(input.textContent).toBe("Read https://example.com/article before class");
    expect(input.sourceUrl).toBeNull();
  });

  test("uses the recovered link as the body for a link-only share", () => {
    const input = buildSharedTextInput({ title: "News", text: "https://example.com/article", url: "" })!;
    expect(input.textContent).toBe("https://example.com/article");
    expect(input.sourceUrl).toBe("https://example.com/article");
  });

  test("trims sentence punctuation around an appended link", () => {
    const input = buildSharedTextInput({ title: "", text: "A useful sentence. https://example.com/article).", url: "" })!;
    expect(input.textContent).toBe("A useful sentence.");
    expect(input.sourceUrl).toBe("https://example.com/article");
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

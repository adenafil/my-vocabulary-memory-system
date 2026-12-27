import { afterEach, describe, expect, test, vi } from "vitest";
import {
  READ_ALOUD_HIGHLIGHT_NAME,
  applyCssHighlight,
  clearCssHighlight,
  findDomRangeForText,
  supportsCssHighlights,
} from "./markdown-highlight";

class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) { this.ranges = ranges; }
}

function installCssHighlights() {
  const highlights = new Map<string, FakeHighlight>();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal("Highlight", FakeHighlight);
  return highlights;
}

function renderMarkup(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("markdown highlight mapping", () => {
  test("detects when the CSS Custom Highlight API is unavailable", () => {
    expect(supportsCssHighlights()).toBe(false);

    vi.stubGlobal("CSS", { highlights: new Map() });
    vi.stubGlobal("Highlight", undefined);
    expect(supportsCssHighlights()).toBe(false);
  });

  test("detects the CSS Custom Highlight API when both pieces are present", () => {
    installCssHighlights();
    expect(supportsCssHighlights()).toBe(true);
  });

  test("maps a plain-text word onto inline markdown formatting", () => {
    const root = renderMarkup("<p>Hello <strong>brave</strong> new <em>world</em>.</p>");
    const range = findDomRangeForText(root, "Hello brave new world.", { start: 6, end: 11 });

    expect(range?.toString()).toBe("brave");
    expect((range?.startContainer.parentElement as HTMLElement | null)?.tagName).toBe("STRONG");
  });

  test("maps a word across block elements and list items", () => {
    const root = renderMarkup("<p>First paragraph</p><ul><li>first item</li><li>second item</li></ul>");
    const plain = "First paragraph first item second item";
    const range = findDomRangeForText(root, plain, { start: plain.indexOf("second"), end: plain.indexOf("second") + 6 });

    expect(range?.toString()).toBe("second");
  });

  test("maps a word split between text nodes", () => {
    const root = renderMarkup("<p>hel<strong>lo</strong></p>");
    const range = findDomRangeForText(root, "hello", { start: 0, end: 5 });

    expect(range?.toString()).toBe("hello");
  });

  test("falls back to matching the same token when rendered and spoken text diverge slightly", () => {
    const root = renderMarkup("<p>Read the docs.</p>");
    const range = findDomRangeForText(root, "Read the docs and more.", { start: 9, end: 13 });

    expect(range?.toString()).toBe("docs");
  });

  test("picks the repeated token nearest the same place in the spoken text", () => {
    const root = renderMarkup("<p>alpha beta alpha beta</p>");
    const plain = "x alpha beta alpha beta";
    const start = plain.lastIndexOf("alpha");
    const range = findDomRangeForText(root, plain, { start, end: start + 5 });

    expect(range?.toString()).toBe("alpha");
    expect(range?.startContainer.textContent?.slice(0, 11)).toBe("alpha beta ");
  });

  test("maps markdown headings, breaks, quotes, and code spans through their visible text", () => {
    const root = renderMarkup("<h2>Heading</h2><p>line one<br>line <em>two</em> and <code>code()</code></p><blockquote><p>quoted</p></blockquote>");
    const plain = "Heading line one line two and code() quoted";
    for (const word of ["Heading", "one", "two", "code()", "quoted"]) {
      const start = plain.indexOf(word);
      const range = findDomRangeForText(root, plain, { start, end: start + word.length });
      expect(range?.toString()).toBe(word);
    }
  });

  test("shares one registry entry across surfaces and cleans up by owner", () => {
    const highlights = installCssHighlights();
    const first = renderMarkup("<p>Hello brave world.</p>");
    const second = renderMarkup("<p>Another spoken word.</p>");

    applyCssHighlight("first", first, "Hello brave world.", { start: 6, end: 11 });
    applyCssHighlight("second", second, "Another spoken word.", { start: 8, end: 14 });

    let entry = highlights.get(READ_ALOUD_HIGHLIGHT_NAME);
    expect(entry?.ranges.map(range => range.toString())).toEqual(["brave", "spoken"]);

    clearCssHighlight("first");
    entry = highlights.get(READ_ALOUD_HIGHLIGHT_NAME);
    expect(entry?.ranges.map(range => range.toString())).toEqual(["spoken"]);

    clearCssHighlight("second");
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);
  });

  test("skips highlighting quietly when the browser does not support it", () => {
    const root = renderMarkup("<p>Hello world.</p>");
    expect(() => applyCssHighlight("owner", root, "Hello world.", { start: 0, end: 5 })).not.toThrow();
  });
});

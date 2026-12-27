import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { markdownToPlainText } from "@/lib/markdown";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
import { MarkdownText } from "./markdown-text";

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MarkdownText spoken highlighting", () => {
  test("highlights the spoken word without changing rendered markdown", () => {
    const highlights = installCssHighlights();
    const value = "A **bold** word and a [link](https://example.com).";
    const plain = markdownToPlainText(value);
    const { rerender, unmount } = render(
      <MarkdownText value={value} highlight={{ text: plain, range: { start: plain.indexOf("bold"), end: plain.indexOf("bold") + 4 } }} />,
    );

    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("href", "https://example.com");
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["bold"]);

    rerender(
      <MarkdownText value={value} highlight={{ text: plain, range: { start: plain.indexOf("link"), end: plain.indexOf("link") + 4 } }} />,
    );
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["link"]);
    expect(screen.getByText("bold").tagName).toBe("STRONG");

    rerender(<MarkdownText value={value} />);
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);

    rerender(<MarkdownText value={value} highlight={{ text: plain, range: { start: plain.indexOf("word"), end: plain.indexOf("word") + 4 } }} />);
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(true);

    unmount();
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);
  });

  test("keeps rendered markdown intact where CSS highlights are unsupported", () => {
    render(<MarkdownText value={"A **bold** word"} highlight={{ text: "A bold word", range: { start: 2, end: 6 } }} />);

    expect(screen.getByText("bold").tagName).toBe("STRONG");
  });
});

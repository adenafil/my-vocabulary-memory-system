import { describe, expect, test } from "vitest";
import type { CaptureThreadItem, PdfTextSpan } from "@/types/api";
import {
  autoSplitCaptureThread,
  canUseThread,
  createThreadDraftItem,
  draftsFromThreadItems,
  isPdfPageCapture,
  MAX_THREAD_ITEM_CHARS,
  splitPdfSpansIntoParagraphs,
  splitTextIntoThreadParagraphs,
  THREAD_MIN_TEXT_CAPTURE_CHARS,
} from "./thread-split";

function span(text: string, x: number, y: number, width: number, height = 0.02): PdfTextSpan {
  return { x, y, width, height, text };
}

function threadItem(overrides: Partial<CaptureThreadItem>): CaptureThreadItem {
  return {
    id: "item-1",
    captureId: "capture-1",
    position: 1,
    text: "Paragraph one.",
    translation: null,
    startOffset: null,
    endOffset: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("splitTextIntoThreadParagraphs", () => {
  test("splits blank-line paragraphs, collapses hard wraps, and records source offsets", () => {
    const input = "First paragraph\nwraps across lines.\n\n  Second paragraph.  \n\n\nThird paragraph.";
    const paragraphs = splitTextIntoThreadParagraphs(input);

    expect(paragraphs.map(paragraph => paragraph.text)).toEqual([
      "First paragraph wraps across lines.",
      "Second paragraph.",
      "Third paragraph.",
    ]);
    expect(paragraphs.map(paragraph => input.slice(paragraph.startOffset!, paragraph.endOffset!))).toEqual([
      "First paragraph\nwraps across lines.",
      "Second paragraph.",
      "Third paragraph.",
    ]);
    expect(new Set(paragraphs.map(paragraph => paragraph.key)).size).toBe(3);
  });

  test("returns no paragraphs for whitespace-only input", () => {
    expect(splitTextIntoThreadParagraphs("  \n\n \t ")).toEqual([]);
  });

  test("splits a very long block into sentence groups below the API limit", () => {
    const sentence = "This sentence is part of one unusually long paragraph that needs dividing. ";
    const input = sentence.repeat(30).trim();
    const paragraphs = splitTextIntoThreadParagraphs(input);

    expect(paragraphs.length).toBeGreaterThan(1);
    for (const paragraph of paragraphs) {
      expect(paragraph.text.length).toBeLessThan(MAX_THREAD_ITEM_CHARS);
      expect(paragraph.startOffset).toBeNull();
      expect(paragraph.endOffset).toBeNull();
    }
    expect(paragraphs.map(paragraph => paragraph.text).join(" ")).toBe(input);
  });
});

describe("splitPdfSpansIntoParagraphs", () => {
  test("groups spans into lines and paragraphs by geometry, headings, and short endings", () => {
    const spans = [
      span("Chapter", 0.1, 0.1, 0.12, 0.04),
      span("One", 0.23, 0.1, 0.08, 0.04),
      span("First", 0.1, 0.2, 0.1),
      span("line of the", 0.21, 0.2, 0.25),
      span("paragraph continues here.", 0.1, 0.23, 0.8),
      span("A short ending.", 0.1, 0.33, 0.25),
      span("hyphen-", 0.1, 0.39, 0.5),
      span("ation check.", 0.1, 0.42, 0.6),
    ];

    expect(splitPdfSpansIntoParagraphs(spans).map(paragraph => paragraph.text)).toEqual([
      "Chapter One",
      "First line of the paragraph continues here.",
      "A short ending.",
      "hyphenation check.",
    ]);
  });

  test("ignores empty spans and returns an empty draft for no usable spans", () => {
    expect(splitPdfSpansIntoParagraphs([
      { x: 0, y: 0, width: 0, height: 0, text: "ignored" },
      { x: 0, y: 0, width: 1, height: 0.02, text: "  " },
    ])).toEqual([]);
  });
});

describe("autoSplitCaptureThread", () => {
  test("prefers PDF span geometry for PDF page captures", () => {
    const paragraphs = autoSplitCaptureThread({
      kind: "image",
      pdfPageNumber: 1,
      pdfPageCount: 2,
      pdfDocumentName: "Book.pdf",
      pdfPageText: "Fallback page text.\n\nSecond fallback paragraph.",
      pdfTextSpans: [
        span("First span paragraph.", 0.1, 0.1, 0.8),
        span("Second span paragraph.", 0.1, 0.3, 0.8),
      ],
    });
    expect(paragraphs.map(paragraph => paragraph.text)).toEqual([
      "First span paragraph.",
      "Second span paragraph.",
    ]);
  });

  test("falls back to PDF page text and then capture context when spans are missing", () => {
    const fromPageText = autoSplitCaptureThread({
      kind: "image",
      pdfPageNumber: 2,
      pdfPageText: "Page one paragraph.\n\nPage two paragraph.",
      pdfTextSpans: [],
    });
    expect(fromPageText.map(paragraph => paragraph.text)).toEqual([
      "Page one paragraph.",
      "Page two paragraph.",
    ]);

    const fromContext = autoSplitCaptureThread({
      kind: "image",
      pdfDocumentName: "Scanned.pdf",
      pdfPageText: "",
      contextText: "Scanned paragraph.",
      pdfTextSpans: [],
    });
    expect(fromContext.map(paragraph => paragraph.text)).toEqual(["Scanned paragraph."]);
  });

  test("splits long text captures and ignores other kinds", () => {
    const text = autoSplitCaptureThread({
      kind: "text",
      textContent: "First paragraph.\n\nSecond paragraph.",
    });
    expect(text.map(paragraph => paragraph.text)).toEqual(["First paragraph.", "Second paragraph."]);
    expect(autoSplitCaptureThread({ kind: "moment", textContent: null })).toEqual([]);
  });
});

describe("thread applicability and drafts", () => {
  test("enables Thread for PDF pages, long text captures, and captures that already have one", () => {
    expect(isPdfPageCapture({ kind: "image", pdfPageNumber: 1 })).toBe(true);
    expect(isPdfPageCapture({ kind: "image", pdfDocumentName: "Book.pdf" })).toBe(true);
    expect(isPdfPageCapture({ kind: "image" })).toBe(false);

    expect(canUseThread({ kind: "image" })).toBe(false);
    expect(canUseThread({ kind: "image", pdfPageNumber: 1 })).toBe(true);
    expect(canUseThread({ kind: "text", textContent: "x".repeat(THREAD_MIN_TEXT_CAPTURE_CHARS - 1) })).toBe(false);
    expect(canUseThread({ kind: "text", textContent: "x".repeat(THREAD_MIN_TEXT_CAPTURE_CHARS) })).toBe(true);
    expect(canUseThread({ kind: "text", textContent: "Short." }, 1)).toBe(true);
    expect(canUseThread({ kind: "moment" }, 1)).toBe(true);
  });

  test("turns saved thread rows into ordered editable drafts", () => {
    const drafts = draftsFromThreadItems([
      threadItem({ id: "item-2", position: 2, text: "Second.", startOffset: 10, endOffset: 17 }),
      threadItem({ id: "item-1", position: 1, text: "First." }),
    ]);
    expect(drafts).toEqual([
      { key: "thread-item-item-1", id: "item-1", text: "First.", startOffset: null, endOffset: null },
      { key: "thread-item-item-2", id: "item-2", text: "Second.", startOffset: 10, endOffset: 17 },
    ]);
  });

  test("creates unique empty draft items", () => {
    const first = createThreadDraftItem();
    const second = createThreadDraftItem("Second.");
    expect(first.text).toBe("");
    expect(first.id).toBeUndefined();
    expect(second.text).toBe("Second.");
    expect(first.key).not.toBe(second.key);
  });
});

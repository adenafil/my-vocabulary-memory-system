import { describe, expect, test } from "vitest";
import { parsePdfPageSelection, pdfDocumentName, pdfTextFromItems } from "./pdf-import";

describe("parsePdfPageSelection", () => {
  test("imports every page when blank", () => {
    expect(parsePdfPageSelection("", 3)).toEqual({ pages: [1, 2, 3], error: null });
    expect(parsePdfPageSelection("  ", 1)).toEqual({ pages: [1], error: null });
  });

  test("parses lists and ranges, deduplicated in page order", () => {
    expect(parsePdfPageSelection("9, 3-5, 3, 1", 10)).toEqual({ pages: [1, 3, 4, 5, 9], error: null });
    expect(parsePdfPageSelection("2-2", 4)).toEqual({ pages: [2], error: null });
  });

  test("rejects pages outside the document and backwards ranges", () => {
    expect(parsePdfPageSelection("0", 4).error).toMatch(/between 1 and 4/);
    expect(parsePdfPageSelection("5", 4).error).toMatch(/between 1 and 4/);
    expect(parsePdfPageSelection("3-2", 4).error).toMatch(/backwards/);
    expect(parsePdfPageSelection("chapter", 4).error).toMatch(/not a page number/);
    expect(parsePdfPageSelection(",", 4).error).toMatch(/at least one page/);
  });
});

describe("pdfDocumentName", () => {
  test("prefers the PDF title, then a cleaned filename", () => {
    expect(pdfDocumentName("  Annual   Report ", "scan.pdf")).toBe("Annual Report");
    expect(pdfDocumentName(null, "my_book-final.PDF")).toBe("my book final");
    expect(pdfDocumentName("", ".pdf")).toBe("PDF document");
  });
});

describe("pdfTextFromItems", () => {
  const viewport = { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] };

  test("places a run in normalized page coordinates", () => {
    const { pageText, spans } = pdfTextFromItems([
      { str: "Hello World", transform: [24, 0, 0, 24, 72, 720], width: 124.008, height: 24, hasEOL: false },
    ], viewport);

    expect(pageText).toBe("Hello World");
    expect(spans).toHaveLength(1);
    expect(spans[0]!.text).toBe("Hello World");
    expect(spans[0]!.x).toBeCloseTo(72 / 612, 5);
    expect(spans[0]!.width).toBeCloseTo(124.008 / 612, 5);
    expect(spans[0]!.y).toBeCloseTo(51.6 / 792, 5);
    expect(spans[0]!.height).toBeCloseTo(25.2 / 792, 5);
  });

  test("joins lines at EOL markers and skips blank runs as spans", () => {
    const { pageText, spans } = pdfTextFromItems([
      { str: "First line", transform: [12, 0, 0, 12, 72, 720], width: 60, height: 12, hasEOL: true },
      { str: "Second", transform: [12, 0, 0, 12, 72, 700], width: 40, height: 12, hasEOL: false },
      { str: " ", transform: [12, 0, 0, 12, 120, 700], width: 4, height: 12, hasEOL: false },
    ], viewport);

    expect(pageText).toBe("First line\nSecond");
    expect(spans.map(span => span.text)).toEqual(["First line", "Second"]);
  });

  test("returns empty text and spans for a scanned page", () => {
    expect(pdfTextFromItems([], viewport)).toEqual({ pageText: "", spans: [] });
  });
});

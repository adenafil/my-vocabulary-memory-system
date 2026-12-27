import type { PdfTextSpan } from "@/types/api";

/** Longest side, in pixels, of a rendered PDF page image. */
export const PDF_PAGE_MAX_DIMENSION = 2_000;
export const PDF_UPLOAD_BATCH_SIZE = 200;

export type PdfPageSelection = {
  pages: number[];
  error: string | null;
};

/**
 * Parses the page picker syntax: blank means every page, otherwise a comma
 * list of pages and ranges ("1, 3-5, 9"). Returns sorted unique 1-based
 * page numbers, or one human-readable error.
 */
export function parsePdfPageSelection(input: string, totalPages: number): PdfPageSelection {
  const trimmed = input.trim();
  if (!trimmed) {
    return { pages: Array.from({ length: totalPages }, (_, index) => index + 1), error: null };
  }
  const pages = new Set<number>();
  for (const rawToken of trimmed.split(",")) {
    const token = rawToken.trim();
    if (!token) continue;
    const match = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!match) {
      return { pages: [], error: `“${token}” is not a page number or range. Use page numbers and ranges like 1, 3-5.` };
    }
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (start < 1 || end < start || end > totalPages) {
      if (end < start) {
        return { pages: [], error: `Range “${token}” runs backwards.` };
      }
      return { pages: [], error: `Pages must be between 1 and ${totalPages}.` };
    }
    for (let page = start; page <= end; page += 1) pages.add(page);
  }
  if (pages.size === 0) {
    return { pages: [], error: "Enter at least one page, or leave the field blank for all pages." };
  }
  return { pages: [...pages].sort((first, second) => first - second), error: null };
}

/** The name stored on every page capture and offered as the Session name. */
export function pdfDocumentName(title: string | null | undefined, filename: string): string {
  const fromTitle = title?.trim().replace(/\s+/g, " ").slice(0, 500);
  if (fromTitle) return fromTitle;
  const fromFilename = filename
    .replace(/\.pdf$/i, "")
    .replace(/[-._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
  return fromFilename || "PDF document";
}

export type PdfTextItemLike = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
};

type ViewportLike = {
  width: number;
  height: number;
  transform: number[];
};

/** Affine composition matching pdf.js `Util.transform(m1, m2)` (apply m2, then m1). */
function transformMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0]! * m2[0]! + m1[2]! * m2[1]!,
    m1[1]! * m2[0]! + m1[3]! * m2[1]!,
    m1[0]! * m2[2]! + m1[2]! * m2[3]!,
    m1[1]! * m2[2]! + m1[3]! * m2[3]!,
    m1[0]! * m2[4]! + m1[2]! * m2[5]! + m1[4]!,
    m1[1]! * m2[4]! + m1[3]! * m2[5]! + m1[5]!,
  ];
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Turns pdf.js text items into normalized overlay spans plus the page's
 * plain text. Coordinates come from the scale-1 viewport, where an item's
 * width is already in page points, so boxes divide straight by the page
 * size. Rotated runs get their axis-aligned bounding box.
 */
export function pdfTextFromItems(
  items: PdfTextItemLike[],
  viewport: ViewportLike,
): { pageText: string; spans: PdfTextSpan[] } {
  const spans: PdfTextSpan[] = [];
  let text = "";
  let previousHasEol = true;
  for (const item of items) {
    if (item.str) {
      const needsSpace = !previousHasEol && text.length > 0 && !/\s$/.test(text) && !/^\s/.test(item.str);
      if (needsSpace) text += " ";
      text += item.str;
    }
    if (item.hasEOL) text += "\n";
    previousHasEol = Boolean(item.hasEOL);
    if (!item.str.trim()) continue;
    const tx = transformMatrix(viewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2]!, tx[3]!);
    const runLength = Math.hypot(tx[0]!, tx[1]!);
    if (fontHeight <= 0 || runLength <= 0 || item.width <= 0 || viewport.width <= 0 || viewport.height <= 0) continue;
    const dirX = tx[0]! / runLength;
    const dirY = tx[1]! / runLength;
    const upX = tx[2]! / fontHeight;
    const upY = tx[3]! / fontHeight;
    const startX = tx[4]!;
    const startY = tx[5]!;
    const endX = startX + dirX * item.width;
    const endY = startY + dirY * item.width;
    const rise = fontHeight * 0.85;
    const drop = fontHeight * 0.2;
    const corners = [
      [startX + upX * rise, startY + upY * rise],
      [endX + upX * rise, endY + upY * rise],
      [startX - upX * drop, startY - upY * drop],
      [endX - upX * drop, endY - upY * drop],
    ];
    const xs = corners.map(([x]) => x!);
    const ys = corners.map(([, y]) => y!);
    const x = clamp01(Math.min(...xs) / viewport.width);
    const y = clamp01(Math.min(...ys) / viewport.height);
    const width = clamp01(Math.max(...xs) / viewport.width) - x;
    const height = clamp01(Math.max(...ys) / viewport.height) - y;
    if (width <= 0 || height <= 0) continue;
    spans.push({ x, y, width, height, text: item.str });
  }
  const pageText = text
    .split("\n")
    .map(line => line.trim())
    .filter((line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1]!.length > 0))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 100_000);
  return { pageText, spans };
}

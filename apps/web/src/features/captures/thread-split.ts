import { splitSentences } from "@/lib/sentence-segmentation";
import type { Capture, CaptureThreadItem, PdfTextSpan } from "@/types/api";

/** Mirrors the API limits in `apps/api/src/modules/captures/capture-thread.ts`. */
export const MAX_THREAD_ITEMS = 200;
export const MAX_THREAD_ITEM_CHARS = 10_000;

/** Short text captures stay as one page-level capture; longer ones can be threaded. */
export const THREAD_MIN_TEXT_CAPTURE_CHARS = 280;
/** Soft target so a long single block becomes a few reviewable paragraphs. */
const THREAD_TARGET_PARAGRAPH_CHARS = 700;

export type ThreadDraftItem = {
  /** Client-only React key; never sent to the API. */
  key: string;
  /** Existing paragraph id; absent on paragraphs that have not been saved yet. */
  id?: string;
  text: string;
  startOffset?: number | null;
  endOffset?: number | null;
};

export type ThreadCaptureSource = {
  kind: Capture["kind"];
  textContent?: string | null;
  contextText?: string | null;
  pdfPageText?: string | null;
  pdfTextSpans?: PdfTextSpan[] | null;
  pdfPageNumber?: number | null;
  pdfPageCount?: number | null;
  pdfDocumentName?: string | null;
};

let draftKeyCounter = 0;

function makeDraftKey() {
  draftKeyCounter += 1;
  return `thread-draft-${draftKeyCounter}`;
}

export function createThreadDraftItem(text = ""): ThreadDraftItem {
  return { key: makeDraftKey(), text };
}

export function isPdfPageCapture(capture: Pick<ThreadCaptureSource, "kind" | "pdfPageNumber" | "pdfPageCount" | "pdfDocumentName" | "pdfPageText" | "pdfTextSpans">): boolean {
  if (capture.kind !== "image") return false;
  return capture.pdfPageNumber != null
    || capture.pdfPageCount != null
    || capture.pdfDocumentName != null
    || capture.pdfPageText != null
    || (capture.pdfTextSpans?.length ?? 0) > 0;
}

/** Thread UI is enabled for PDF page captures and long text captures. */
export function canUseThread(
  capture: Pick<ThreadCaptureSource, "kind" | "textContent" | "pdfPageNumber" | "pdfPageCount" | "pdfDocumentName" | "pdfPageText" | "pdfTextSpans">,
  threadItemCount = 0,
): boolean {
  if (threadItemCount > 0) return true;
  if (isPdfPageCapture(capture)) return true;
  return capture.kind === "text" && (capture.textContent?.trim().length ?? 0) >= THREAD_MIN_TEXT_CAPTURE_CHARS;
}

export function draftsFromThreadItems(items: readonly CaptureThreadItem[]): ThreadDraftItem[] {
  return [...items]
    .sort((left, right) => left.position - right.position)
    .map(item => ({
      key: `thread-item-${item.id}`,
      id: item.id,
      text: item.text,
      startOffset: item.startOffset,
      endOffset: item.endOffset,
    }));
}

function splitLongText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    if (word.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let start = 0; start < word.length; start += maxChars) {
        chunks.push(word.slice(start, start + maxChars));
      }
      continue;
    }
    if (!current) current = word;
    else if (current.length + 1 + word.length <= maxChars) current = `${current} ${word}`;
    else {
      chunks.push(current);
      current = word;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitParagraphText(text: string, softLimit = THREAD_TARGET_PARAGRAPH_CHARS, maxChars = MAX_THREAD_ITEM_CHARS): string[] {
  if (text.length <= softLimit) return [text];
  const sentences = splitSentences(text);
  const parts = (sentences.length > 0 ? sentences : [text]).flatMap(sentence => (
    sentence.length <= maxChars ? [sentence] : splitLongText(sentence, maxChars)
  ));
  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if (!current) current = part;
    else if (current.length + 1 + part.length <= softLimit) current = `${current} ${part}`;
    else {
      if (current.trim()) chunks.push(current.trim());
      current = part;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

function collapseBlock(raw: string): string {
  return raw
    .replace(/[ \t]*\n[ \t]*/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits plain text into ordered paragraphs on blank lines. Hard-wrapped lines
 * inside a block collapse to spaces; very long blocks fall back to sentence
 * groups so the review step has sensible pieces to edit.
 */
export function splitTextIntoThreadParagraphs(input: string): ThreadDraftItem[] {
  const text = input.replace(/\r\n?/g, "\n");
  if (!text.trim()) return [];

  const blocks: Array<{ raw: string; start: number }> = [];
  const separator = /\n[ \t]*\n+/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = separator.exec(text)) !== null) {
    blocks.push({ raw: text.slice(lastIndex, match.index), start: lastIndex });
    lastIndex = match.index + match[0].length;
  }
  blocks.push({ raw: text.slice(lastIndex), start: lastIndex });

  const paragraphs: ThreadDraftItem[] = [];
  for (const block of blocks) {
    if (paragraphs.length >= MAX_THREAD_ITEMS) break;
    const leadingWhitespace = block.raw.length - block.raw.trimStart().length;
    const trimmedRaw = block.raw.trim();
    const collapsed = collapseBlock(trimmedRaw);
    if (!collapsed) continue;
    if (collapsed.length <= THREAD_TARGET_PARAGRAPH_CHARS) {
      paragraphs.push({
        key: makeDraftKey(),
        text: collapsed,
        startOffset: block.start + leadingWhitespace,
        endOffset: block.start + leadingWhitespace + trimmedRaw.length,
      });
      continue;
    }
    const chunks = splitParagraphText(collapsed);
    if (chunks.length === 1) {
      paragraphs.push({
        key: makeDraftKey(),
        text: chunks[0]!,
        startOffset: block.start + leadingWhitespace,
        endOffset: block.start + leadingWhitespace + trimmedRaw.length,
      });
      continue;
    }
    for (const chunk of chunks) {
      if (paragraphs.length >= MAX_THREAD_ITEMS) break;
      paragraphs.push({ key: makeDraftKey(), text: chunk, startOffset: null, endOffset: null });
    }
  }
  return paragraphs;
}

type SpanLine = {
  spans: PdfTextSpan[];
  y: number;
  bottom: number;
  height: number;
  left: number;
  right: number;
  width: number;
  text: string;
};

function lineText(spans: PdfTextSpan[]): string {
  let result = "";
  for (const span of spans) {
    const piece = span.text.trim();
    if (!piece) continue;
    if (!result) {
      result = piece;
      continue;
    }
    const attaches = /^[.,;:!?)}\]%]/.test(piece) || /^['’]/.test(piece) || /[-'’/]$/.test(result);
    result += attaches ? piece : ` ${piece}`;
  }
  return result.trim();
}

function spansToLines(spans: readonly PdfTextSpan[]): SpanLine[] {
  const sorted = spans
    .filter(span => span.text.trim().length > 0 && span.width > 0 && span.height > 0)
    .map(span => ({ ...span }))
    .sort((left, right) => left.y - right.y || left.x - right.x);
  if (sorted.length === 0) return [];

  const grouped: PdfTextSpan[][] = [];
  let current: PdfTextSpan[] = [];
  let currentCenter = 0;
  let currentHeight = 0;
  for (const span of sorted) {
    const center = span.y + span.height / 2;
    const tolerance = Math.max(0.008, Math.max(currentHeight, span.height) * 0.55);
    if (current.length > 0 && Math.abs(center - currentCenter) <= tolerance) {
      current.push(span);
      currentCenter = (currentCenter * (current.length - 1) + center) / current.length;
      currentHeight = Math.max(currentHeight, span.height);
    } else {
      if (current.length > 0) grouped.push(current);
      current = [span];
      currentCenter = center;
      currentHeight = span.height;
    }
  }
  if (current.length > 0) grouped.push(current);

  return grouped
    .map((lineSpans) => {
      const ordered = [...lineSpans].sort((left, right) => left.x - right.x);
      const y = Math.min(...ordered.map(span => span.y));
      const bottom = Math.max(...ordered.map(span => span.y + span.height));
      const height = Math.max(...ordered.map(span => span.height));
      const left = Math.min(...ordered.map(span => span.x));
      const right = Math.max(...ordered.map(span => span.x + span.width));
      return { spans: ordered, y, bottom, height, left, right, width: right - left, text: lineText(ordered) };
    })
    .filter(line => line.text.length > 0)
    .sort((left, right) => left.y - right.y || left.left - right.left);
}

function median(values: number[]): number {
  const usable = values.filter(value => Number.isFinite(value)).sort((left, right) => left - right);
  if (usable.length === 0) return 0;
  const middle = Math.floor(usable.length / 2);
  return usable.length % 2 === 0 ? (usable[middle - 1]! + usable[middle]!) / 2 : usable[middle]!;
}

function joinLines(lines: readonly SpanLine[]): string {
  let result = "";
  for (const line of lines) {
    const piece = line.text.trim();
    if (!piece) continue;
    if (!result) {
      result = piece;
    } else if (/-$/.test(result) && /^[a-z]/.test(piece)) {
      result = `${result.slice(0, -1)}${piece}`;
    } else {
      result = `${result} ${piece}`;
    }
  }
  return result.trim();
}

/**
 * Rebuilds paragraphs from PDF text spans using line geometry. Large vertical
 * gaps, font-size jumps (headings), and full-stop short lines separate
 * paragraphs; editable review catches any heuristic misfires.
 */
export function splitPdfSpansIntoParagraphs(spans: readonly PdfTextSpan[]): ThreadDraftItem[] {
  const lines = spansToLines(spans);
  if (lines.length === 0) return [];

  const medianHeight = median(lines.map(line => line.height)) || 0.02;
  const medianWidth = median(lines.map(line => line.width).filter(width => width > 0)) || 0.5;
  const steps: number[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const step = lines[index]!.y - lines[index - 1]!.y;
    if (step > 0) steps.push(step);
  }
  const medianStep = median(steps) || medianHeight * 1.2;

  const groups: SpanLine[][] = [];
  let group: SpanLine[] = [];
  for (const line of lines) {
    if (group.length > 0) {
      const previous = group[group.length - 1]!;
      const deltaY = line.y - previous.y;
      const gap = line.y - previous.bottom;
      const isHeading = previous.height > medianHeight * 1.25 || line.height > medianHeight * 1.25;
      const verticalBreak = deltaY > medianStep * 1.5 || gap > medianHeight * 0.85;
      const shortLineEnd = previous.width < medianWidth * 0.55 && /[.!?:"”’)\]…]$/.test(previous.text);
      if (isHeading || verticalBreak || shortLineEnd) {
        groups.push(group);
        group = [];
      }
    }
    group.push(line);
  }
  if (group.length > 0) groups.push(group);

  const paragraphs: ThreadDraftItem[] = [];
  for (const paragraphLines of groups) {
    if (paragraphs.length >= MAX_THREAD_ITEMS) break;
    const text = joinLines(paragraphLines);
    if (!text) continue;
    for (const chunk of splitLongText(text, MAX_THREAD_ITEM_CHARS)) {
      if (paragraphs.length >= MAX_THREAD_ITEMS) break;
      paragraphs.push({ key: makeDraftKey(), text: chunk, startOffset: null, endOffset: null });
    }
  }
  return paragraphs;
}

/** Builds the editable review draft from a capture's page text or span geometry. */
export function autoSplitCaptureThread(capture: ThreadCaptureSource): ThreadDraftItem[] {
  if (capture.kind === "image") {
    if (capture.pdfTextSpans && capture.pdfTextSpans.length > 0) {
      const fromSpans = splitPdfSpansIntoParagraphs(capture.pdfTextSpans);
      if (fromSpans.length > 0) return fromSpans;
    }
    const fallbackText = capture.pdfPageText?.trim() ? capture.pdfPageText : capture.contextText ?? "";
    return splitTextIntoThreadParagraphs(fallbackText);
  }
  if (capture.kind === "text") {
    return splitTextIntoThreadParagraphs(capture.textContent ?? "");
  }
  return [];
}

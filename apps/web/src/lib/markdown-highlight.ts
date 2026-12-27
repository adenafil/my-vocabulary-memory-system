import { scrollRangeIntoViewIfNeeded } from "./highlight-scroll";

export type TextHighlightRange = { start: number; end: number };

/** The single registered CSS Custom Highlight used for spoken markdown text. */
export const READ_ALOUD_HIGHLIGHT_NAME = "read-aloud";

const ownerRanges = new Map<string, Range[]>();

function getRegistry(): HighlightRegistry | null {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return null;
  const registry = CSS.highlights;
  return registry && typeof registry.set === "function" && typeof Highlight === "function" ? registry : null;
}

/** Feature detector for browsers that support the CSS Custom Highlight API. */
export function supportsCssHighlights(): boolean {
  return getRegistry() !== null;
}

function syncRegistry() {
  const registry = getRegistry();
  if (!registry) return;
  const ranges = [...ownerRanges.values()].flat();
  if (ranges.length === 0) {
    registry.delete(READ_ALOUD_HIGHLIGHT_NAME);
    return;
  }
  registry.set(READ_ALOUD_HIGHLIGHT_NAME, new Highlight(...ranges));
}

/** Removes one rendered markdown surface from the shared highlight registry. */
export function clearCssHighlight(ownerId: string): void {
  if (!ownerRanges.has(ownerId)) return;
  ownerRanges.delete(ownerId);
  syncRegistry();
}

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT",
  "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6",
  "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE",
  "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);

type NormalizedSegment = {
  node: Text | null;
  normStart: number;
  normEnd: number;
  /** Raw character offset in `node` that corresponds to `normStart`. */
  rawStart: number;
};

type NormalizedDomText = {
  text: string;
  segments: NormalizedSegment[];
};

/**
 * Concatenates an element's visible text the same way `markdownToPlainText`
 * collapses prose, while remembering how each normalized character maps back
 * to its DOM text node.
 */
function normalizeDomText(root: HTMLElement): NormalizedDomText {
  let output = "";
  const segments: NormalizedSegment[] = [];
  let pendingSpace = false;

  const appendText = (node: Text | null, raw: string) => {
    let index = 0;
    while (index < raw.length) {
      if (/\s/.test(raw[index]!)) {
        if (output.length > 0) pendingSpace = true;
        index += 1;
        continue;
      }
      if (pendingSpace) {
        if (output.length > 0 && !output.endsWith(" ")) {
          segments.push({ node: null, normStart: output.length, normEnd: output.length + 1, rawStart: 0 });
          output += " ";
        }
        pendingSpace = false;
      }
      const start = index;
      index += 1;
      while (index < raw.length && !/\s/.test(raw[index]!)) index += 1;
      const normStart = output.length;
      output += raw.slice(start, index);
      if (node) {
        segments.push({ node, normStart, normEnd: output.length, rawStart: start });
      }
    }
  };

  const walk = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        appendText(child as Text, (child as Text).data);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      const tag = element.tagName.toUpperCase();
      if (SKIP_TAGS.has(tag)) continue;
      if (tag === "BR") {
        if (output.length > 0) pendingSpace = true;
        continue;
      }
      if (tag === "IMG") {
        const alt = element.getAttribute("alt") ?? "";
        if (alt) appendText(null, alt);
        continue;
      }
      if (tag === "INPUT" || tag === "TEXTAREA") continue;
      const block = BLOCK_TAGS.has(tag);
      if (block && output.length > 0) pendingSpace = true;
      walk(element);
      if (block && output.length > 0) pendingSpace = true;
    }
  };

  walk(root);
  return { text: output, segments };
}

function locatePlainRange(plainText: string, normalized: string, range: TextHighlightRange): TextHighlightRange | null {
  if (normalized === plainText) return range;
  const plainTokens = [...plainText.matchAll(/\S+/g)];
  const domTokens = [...normalized.matchAll(/\S+/g)];
  let plainIndex = plainTokens.findIndex(match => (match.index ?? 0) <= range.start && (match.index ?? 0) + match[0].length >= range.end);
  if (plainIndex === -1) {
    plainIndex = plainTokens.findIndex(match => (match.index ?? 0) < range.end && (match.index ?? 0) + match[0].length > range.start);
  }
  const token = plainTokens[plainIndex]?.[0];
  if (!token) {
    const phrase = plainText.slice(range.start, range.end);
    if (!phrase) return null;
    const found = normalized.indexOf(phrase);
    return found === -1 ? null : { start: found, end: found + phrase.length };
  }
  const expected = plainTokens.length > 0 ? (plainIndex / plainTokens.length) * domTokens.length : 0;
  let best: RegExpMatchArray | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < domTokens.length; index += 1) {
    const match = domTokens[index]!;
    if (match[0] !== token) continue;
    // Compare token positions, not character offsets, so repeated words map to
    // the occurrence that is nearest the same place in the spoken text.
    const distance = Math.abs(index - expected);
    if (distance < bestDistance) {
      best = match;
      bestDistance = distance;
    }
  }
  if (best) return { start: best.index ?? 0, end: (best.index ?? 0) + best[0].length };
  const found = normalized.indexOf(token);
  return found === -1 ? null : { start: found, end: found + token.length };
}

function mapNormalizedRange(normalized: NormalizedDomText, start: number, end: number): Range | null {
  const matches = normalized.segments.filter(segment => segment.node && segment.normEnd > start && segment.normStart < end);
  if (matches.length === 0) return null;
  const first = matches[0]!;
  const last = matches[matches.length - 1]!;
  const firstNode = first.node!;
  const lastNode = last.node!;
  const firstLength = firstNode.data.length;
  const lastLength = lastNode.data.length;
  const startOffset = first.normStart >= start
    ? first.rawStart
    : Math.min(firstLength, first.rawStart + (start - first.normStart));
  const endOffset = last.normEnd <= end
    ? Math.min(lastLength, last.rawStart + (last.normEnd - last.normStart))
    : Math.min(lastLength, last.rawStart + (end - last.normStart));
  if (firstNode === lastNode && endOffset <= startOffset) return null;
  const domRange = document.createRange();
  domRange.setStart(firstNode, startOffset);
  domRange.setEnd(lastNode, endOffset);
  return domRange;
}

/** Finds the DOM range inside a rendered markdown element for a plain-text range. */
export function findDomRangeForText(root: HTMLElement, plainText: string, range: TextHighlightRange): Range | null {
  if (!plainText || !Number.isFinite(range.start) || !Number.isFinite(range.end)) return null;
  if (range.start < 0 || range.end <= range.start) return null;
  const normalized = normalizeDomText(root);
  const mapped = locatePlainRange(plainText, normalized.text, range);
  if (!mapped) return null;
  return mapNormalizedRange(normalized, mapped.start, mapped.end);
}

/**
 * Applies the spoken-word highlight to a rendered markdown surface. Returns
 * quietly when the browser does not support CSS Custom Highlights so the
 * formatting of the rendered markdown is never touched.
 */
export function applyCssHighlight(ownerId: string, root: HTMLElement, plainText: string, range: TextHighlightRange): void {
  if (!supportsCssHighlights()) {
    clearCssHighlight(ownerId);
    return;
  }
  const domRange = findDomRangeForText(root, plainText, range);
  if (!domRange) {
    clearCssHighlight(ownerId);
    return;
  }
  ownerRanges.set(ownerId, [domRange]);
  syncRegistry();
  scrollRangeIntoViewIfNeeded(domRange);
}

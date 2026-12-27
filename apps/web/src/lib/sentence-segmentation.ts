const abbreviatingTitle = "(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|e\\.g|i\\.e|U\\.S|a\\.m|p\\.m|[A-Z])";
const abbreviationFragment = new RegExp(`^(?:${abbreviatingTitle}\\.(?:\\s+(?:and|&)\\s+${abbreviatingTitle}\\.)?)$`);

export type SentenceRange = { start: number; end: number };

function trimRange(value: string, start: number, end: number): SentenceRange | null {
  let from = start;
  let to = end;
  while (from < to && /\s/.test(value[from]!)) from += 1;
  while (to > from && /\s/.test(value[to - 1]!)) to -= 1;
  return to > from ? { start: from, end: to } : null;
}

/** Some engines still cut a leading "Dr." or an initial into its own segment. */
function mergeAbbreviationRanges(value: string, ranges: SentenceRange[]): SentenceRange[] {
  const merged: SentenceRange[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && abbreviationFragment.test(value.slice(previous.start, previous.end))) {
      previous.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/**
 * Segments a block of prose into sentence ranges in the original string.
 *
 * `Intl.Segmenter` understands abbreviations, decimals, and quoted dialogue
 * better than a punctuation regex. The fallback keeps older runtimes working.
 */
export function splitSentenceRanges(block: string): SentenceRange[] {
  const trimmed = block.trim();
  if (!trimmed) return [];
  const leading = block.length - block.trimStart().length;
  const ranges: SentenceRange[] = [];

  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
    for (const part of segmenter.segment(trimmed)) {
      const range = trimRange(trimmed, part.index, part.index + part.segment.length);
      if (range) ranges.push(range);
    }
  } else {
    const pattern = /[^.!?…。！？]+[.!?…。！？]*/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(trimmed)) !== null) {
      const range = trimRange(trimmed, match.index, match.index + match[0].length);
      if (range) ranges.push(range);
    }
    if (ranges.length === 0) ranges.push({ start: 0, end: trimmed.length });
  }

  return mergeAbbreviationRanges(trimmed, ranges).map(range => ({
    start: range.start + leading,
    end: range.end + leading,
  }));
}

/** Segments a block of prose into trimmed sentence strings. */
export function splitSentences(block: string): string[] {
  return splitSentenceRanges(block).map(range => block.slice(range.start, range.end));
}

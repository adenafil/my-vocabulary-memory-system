export type SpeechRange = { start: number; end: number };
export type SpeechWord = SpeechRange & { text: string };

export type SpokenPart = { text: string; start: number };

/** Splits a chunk into spoken words while keeping original character offsets. */
export function splitSpeechWords(text: string): SpeechWord[] {
  const words: SpeechWord[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    words.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return words;
}

/**
 * Turns an engine's boundary character index into the word range it points at.
 * Punctuation and surrounding whitespace are skipped the same way as before.
 */
export function wordRangeFromBoundary(text: string, charIndex: number): SpeechRange | null {
  if (!Number.isFinite(charIndex)) return null;
  let cursor = Math.floor(charIndex);
  if (cursor < 0 || cursor >= text.length) return null;
  if (/\s/.test(text[cursor]!)) {
    while (cursor < text.length && /\s/.test(text[cursor]!)) cursor += 1;
    if (cursor >= text.length) return null;
  }
  let start = cursor;
  while (start > 0 && !/\s/.test(text[start - 1]!)) start -= 1;
  let end = cursor;
  while (end < text.length && !/\s/.test(text[end]!)) end += 1;
  return end > start ? { start, end } : null;
}

/** Finds the index into `words` that a boundary event points at. */
export function wordIndexFromBoundary(text: string, words: readonly SpeechWord[], charIndex: number): number {
  const range = wordRangeFromBoundary(text, charIndex);
  if (!range) return -1;
  const index = words.findIndex(word => word.start === range.start && word.end === range.end);
  if (index !== -1) return index;
  return words.findIndex(word => word.start <= range.start && range.start < word.end);
}

/** Maps a chunk-local range back onto the original passage, following offsets. */
export function mapChunkRange(
  chunk: { offsets: readonly number[] },
  start: number,
  end: number,
): SpeechRange | null {
  let first = Number.POSITIVE_INFINITY;
  let last = -1;
  const limit = Math.min(end, chunk.offsets.length);
  for (let index = Math.max(0, start); index < limit; index += 1) {
    const offset = chunk.offsets[index];
    if (offset === undefined || offset < 0) continue;
    if (offset < first) first = offset;
    if (offset + 1 > last) last = offset + 1;
  }
  return last > first ? { start: first, end: last } : null;
}

/** Keeps only the part of a range that falls inside a visible segment. */
export function toSegmentRange(range: SpeechRange | null, start: number, length: number): SpeechRange | null {
  if (!range) return null;
  const from = Math.max(range.start, start);
  const to = Math.min(range.end, start + length);
  return to > from ? { start: from - start, end: to - start } : null;
}

/**
 * Joins separately rendered text segments the same way the readers speak them
 * (". " between non-empty parts) and reports each part's offset in the result.
 */
export function joinSpokenParts(parts: ReadonlyArray<string | null | undefined>): {
  text: string;
  parts: Array<SpokenPart | null>;
} {
  let text = "";
  const result: Array<SpokenPart | null> = [];
  for (const raw of parts) {
    const value = raw ?? "";
    if (!value.trim()) {
      result.push(null);
      continue;
    }
    if (text.length > 0) text += ". ";
    const start = text.length;
    text += value;
    result.push({ text: value, start });
  }
  return { text, parts: result };
}

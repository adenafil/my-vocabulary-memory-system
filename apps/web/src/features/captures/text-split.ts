import { splitSentences } from "@/lib/sentence-segmentation";

export const MAX_SPLIT_INPUT_CHARS = 50_000;
export const MAX_SPLIT_CARDS = 200;
export const MAX_CARD_CHARS = 10_000;

export type TextSplitMode = "sentence" | "paragraph";

/** Collapses PDF/EPUB hard wraps without losing paragraph boundaries. */
function normalizeBlock(block: string): string {
  return block.replace(/[ \t]*\n[ \t]*/g, " ").replace(/\s+/g, " ").trim();
}

/** Splits an over-limit block into safe pieces, preferring sentence and word boundaries. */
function splitLongBlock(block: string, maxChars: number): string[] {
  if (block.length <= maxChars) return [block];

  const chunks: string[] = [];
  let current = "";
  const parts = splitSentences(block).flatMap((sentence) => {
    if (sentence.length <= maxChars) return [sentence];
    return splitLongWord(sentence, maxChars);
  });

  for (const part of parts) {
    if (!current) current = part;
    else if (current.length + 1 + part.length <= maxChars) current = `${current} ${part}`;
    else {
      chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitLongWord(part: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const word of part.split(/\s+/)) {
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

/**
 * Splits a pasted page into capture-sized text chunks.
 *
 * Paragraphs are separated by blank lines. Sentence mode then keeps each
 * sentence independent; paragraph mode keeps each block together. Both modes
 * collapse hard-wrapped lines inside a block and never return an empty chunk.
 */
export function splitTextIntoCaptures(input: string, mode: TextSplitMode): string[] {
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  const blocks = text
    .split(/\n\s*\n+/)
    .map(normalizeBlock)
    .filter(Boolean);

  const chunks = mode === "paragraph"
    ? blocks
    : blocks.flatMap((block) => splitSentences(block));

  return chunks
    .flatMap((chunk) => splitLongBlock(chunk, MAX_CARD_CHARS))
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

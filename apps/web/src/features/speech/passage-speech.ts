/**
 * Some speech engines cut off long utterances — Chrome historically stops
 * around fifteen seconds — so passages are queued as short chunks. The limit
 * leaves comfortable room for slower reading speeds.
 */
export const PASSAGE_CHUNK_MAX_CHARS = 160;

function splitSentences(block: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
    return [...segmenter.segment(block)].map(part => part.segment.trim()).filter(Boolean);
  }
  return block.match(/[^.!?…]+[.!?…]*/g)?.map(part => part.trim()).filter(Boolean) ?? [block];
}

/** Splits a sentence that is still too long, preferring word boundaries. */
function splitLongPart(part: string, maxChars: number): string[] {
  if (part.length <= maxChars) return [part];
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
 * Splits a passage into utterances that are safe to queue in one go.
 * Paragraphs and sentences stay intact where they fit, and short neighbouring
 * sentences are packed together so playback doesn't stutter between them.
 */
export function splitPassageForSpeech(text: string, maxChars = PASSAGE_CHUNK_MAX_CHARS): string[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map(block => block.trim())
    .filter(Boolean);
  const parts = blocks.flatMap(block =>
    splitSentences(block).flatMap(sentence => splitLongPart(sentence, limit)),
  );

  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if (!current) current = part;
    else if (current.length + 1 + part.length <= limit) current = `${current} ${part}`;
    else {
      chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

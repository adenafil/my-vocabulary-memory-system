import { splitSentenceRanges } from "@/lib/sentence-segmentation";

/**
 * Some speech engines cut off long utterances — Chrome historically stops
 * around fifteen seconds — so passages are queued as short chunks. The limit
 * leaves comfortable room for slower reading speeds.
 */
export const PASSAGE_CHUNK_MAX_CHARS = 160;

export type SpeechChunk = {
  text: string;
  /**
   * Original-passage offset for each UTF-16 code unit in `text`, so word
   * boundary events can be mapped back onto the visible passage. Inserted
   * joining spaces use -1.
   */
  offsets: number[];
};

type MappedText = SpeechChunk;

function combinePieces(left: MappedText, right: MappedText): MappedText {
  return {
    text: `${left.text} ${right.text}`,
    offsets: [...left.offsets, -1, ...right.offsets],
  };
}

function copyPiece(piece: MappedText): MappedText {
  return { text: piece.text, offsets: [...piece.offsets] };
}

/** Normalizes CRLF while remembering each character's original offset. */
function normalizeWithOffsets(text: string): MappedText {
  let normalized = "";
  const offsets: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\r") {
      if (text[index + 1] === "\n") continue;
      normalized += "\n";
      offsets.push(index);
    } else {
      normalized += char;
      offsets.push(index);
    }
  }
  return { text: normalized, offsets };
}

/** Splits a sentence that is still too long, preferring word boundaries. */
function splitLongMappedPart(part: MappedText, maxChars: number): MappedText[] {
  if (part.text.length <= maxChars) return [part];
  const words: MappedText[] = [];
  const wordPattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordPattern.exec(part.text)) !== null) {
    words.push({
      text: match[0],
      offsets: part.offsets.slice(match.index, match.index + match[0].length),
    });
  }

  const pieces: MappedText[] = [];
  let current: MappedText | null = null;
  const pushCurrent = () => {
    if (!current) return;
    pieces.push(current);
    current = null;
  };

  for (const word of words) {
    if (word.text.length > maxChars) {
      pushCurrent();
      for (let start = 0; start < word.text.length; start += maxChars) {
        pieces.push({
          text: word.text.slice(start, start + maxChars),
          offsets: word.offsets.slice(start, start + maxChars),
        });
      }
      continue;
    }
    if (!current) current = copyPiece(word);
    else if (current.text.length + 1 + word.text.length <= maxChars) current = combinePieces(current, word);
    else {
      pushCurrent();
      current = copyPiece(word);
    }
  }
  pushCurrent();
  return pieces;
}

/**
 * Splits a passage into offset-preserving utterances that are safe to queue in
 * one go. Paragraphs and sentences stay intact where they fit, and short
 * neighbouring sentences are packed together so playback doesn't stutter.
 */
export function splitPassageForSpeechChunks(text: string, maxChars = PASSAGE_CHUNK_MAX_CHARS): SpeechChunk[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const normalized = normalizeWithOffsets(text);
  const parts: MappedText[] = [];

  const blockPattern = /[^\n]+/g;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockPattern.exec(normalized.text)) !== null) {
    const raw = blockMatch[0];
    const leading = raw.length - raw.trimStart().length;
    const value = raw.trim();
    if (!value) continue;
    const blockStart = blockMatch.index + leading;
    const blockText = normalized.text.slice(blockStart, blockStart + value.length);
    for (const range of splitSentenceRanges(blockText)) {
      const sentenceStart = blockStart + range.start;
      const sentenceEnd = blockStart + range.end;
      const sentence: MappedText = {
        text: normalized.text.slice(sentenceStart, sentenceEnd),
        offsets: normalized.offsets.slice(sentenceStart, sentenceEnd),
      };
      parts.push(...splitLongMappedPart(sentence, limit));
    }
  }

  const chunks: SpeechChunk[] = [];
  let current: MappedText | null = null;
  for (const part of parts) {
    if (!current) current = copyPiece(part);
    else if (current.text.length + 1 + part.text.length <= limit) current = combinePieces(current, part);
    else {
      chunks.push(current);
      current = copyPiece(part);
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Splits a passage into the utterance strings queued by the reader. */
export function splitPassageForSpeech(text: string, maxChars = PASSAGE_CHUNK_MAX_CHARS): string[] {
  return splitPassageForSpeechChunks(text, maxChars).map(chunk => chunk.text);
}

/** Wraps already-plain text as one utterance chunk with identity offsets. */
export function plainSpeechChunk(text: string): SpeechChunk {
  return {
    text,
    offsets: Array.from({ length: text.length }, (_, index) => index),
  };
}

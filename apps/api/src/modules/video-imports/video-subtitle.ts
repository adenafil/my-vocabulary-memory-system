export type VideoCueLike = {
  position?: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type VideoCue = {
  position: number;
  startMs: number;
  endMs: number;
  text: string;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  laquo: "«",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: "\"",
  raquo: "»",
  rdquo: "”",
  rsquo: "’",
};

/**
 * Applies a manual sync correction and drops cues that no longer have a
 * positive duration. Positions are rebuilt so the video queue and the upload
 * batch stay contiguous.
 */
export function applyCueOffset(cues: readonly VideoCueLike[], offsetMs: number): VideoCue[] {
  const offset = Number.isFinite(offsetMs) ? Math.trunc(offsetMs) : 0;
  return cues
    .map((cue) => ({
      startMs: Math.max(0, cue.startMs + offset),
      endMs: Math.max(0, cue.endMs + offset),
      text: cue.text,
    }))
    .filter((cue) => cue.endMs > cue.startMs)
    .map((cue, position) => ({ ...cue, position }));
}

/**
 * Samples after the start of a cue, not at its exact midpoint. Cutting at
 * 40% keeps short cues readable and avoids landing on the next cut for long
 * cues. The 50 ms tail guard keeps the sample inside the cue.
 */
export function sampleTimeMs(startMs: number, endMs: number): number {
  const safeStart = Math.max(0, startMs);
  const safeEnd = Math.max(safeStart, endMs);
  const duration = Math.max(0, safeEnd - safeStart);
  const offset = Math.min(1_200, Math.max(250, Math.round(duration * 0.4)));
  const sample = Math.min(safeStart + offset, safeEnd - 50);
  return Math.max(safeStart, sample);
}

export function formatTimecode(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

export function normalizeSubtitleText(input: string): string {
  if (!input) return "";
  return decodeEntities(
    input
      .replace(/\r\n?/g, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-zA-Z][^>]*>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .replace(/\u00a0/g, " "),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

/**
 * Roboto SemiBold averages about 0.47em per character for mixed English prose.
 * Pango still re-wraps any line that ends up wider than the text box, so this
 * is a starting budget rather than an exact text measurement.
 */
const AVERAGE_CHARACTER_WIDTH_EM = 0.47;
const DIALOGUE_LINE_PATTERN = /^[-–—]\s/;

/**
 * Converts the pixel width of the subtitle box into a character budget. A
 * fixed count wastes most of a wide frame: 42 characters is only about 60% of
 * the 1050px subtitle box at the default 34px font.
 */
export function subtitleCharactersPerLine(textWidth: number, fontSize: number): number {
  const width = Math.max(1, textWidth);
  const size = Math.max(1, fontSize);
  return Math.max(8, Math.floor(width / (size * AVERAGE_CHARACTER_WIDTH_EM)));
}

/**
 * Joins the source file's hard-wrapped lines into paragraphs so the burned
 * text can use the full frame width. A line that starts with a dialogue dash
 * keeps its break because it marks a different speaker.
 */
function reflowSubtitleLines(input: string): string[] {
  const normalized = normalizeSubtitleText(input);
  if (!normalized) return [];
  const paragraphs: string[] = [];

  for (const line of normalized.split("\n")) {
    const currentIndex = paragraphs.length - 1;
    if (currentIndex < 0 || DIALOGUE_LINE_PATTERN.test(line)) {
      paragraphs.push(line);
      continue;
    }
    paragraphs[currentIndex] = `${paragraphs[currentIndex]!} ${line}`;
  }

  return paragraphs;
}

/**
 * Wraps cue text for burning at `maxCharacters` per line. Source line breaks
 * are reflowed so the caption can use the full frame width; dialogue turns
 * keep their breaks. The result is capped at `maxLines`, with an ellipsis when
 * the tail is dropped.
 */
export function wrapSubtitleText(
  input: string,
  maxCharacters: number,
  maxLines = 3,
): string[] {
  const paragraphs = reflowSubtitleLines(input);
  if (paragraphs.length === 0) return [];
  const limit = Math.max(8, Math.floor(maxCharacters));
  const lineLimit = Math.max(1, Math.floor(maxLines));
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    let current = "";
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= limit) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      if (word.length <= limit) {
        current = word;
        continue;
      }
      for (let index = 0; index < word.length; index += limit) {
        const chunk = word.slice(index, index + limit);
        if (index + limit < word.length) lines.push(chunk);
        else current = chunk;
      }
    }
    if (current) lines.push(current);
  }

  if (lines.length <= lineLimit) return lines;
  const kept = lines.slice(0, lineLimit);
  kept[lineLimit - 1] = ellipsizeLine(kept[lineLimit - 1] ?? "", limit);
  return kept;
}

function ellipsizeLine(value: string, limit: number): string {
  if (value.length < limit) return `${value}…`;
  return `${value.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

export function escapePango(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]+));/gi, (match, hex: string | undefined, decimal: string | undefined, named: string | undefined) => {
    if (hex) {
      const codePoint = Number.parseInt(hex, 16);
      return safeCodePoint(codePoint) ?? match;
    }
    if (decimal) {
      const codePoint = Number.parseInt(decimal, 10);
      return safeCodePoint(codePoint) ?? match;
    }
    return named ? NAMED_ENTITIES[named.toLowerCase()] ?? match : match;
  });
}

function safeCodePoint(value: number): string | null {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) return null;
  try {
    return String.fromCodePoint(value);
  } catch {
    return null;
  }
}

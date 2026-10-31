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
 * Wraps cue text for burning. Explicit SRT line breaks are kept, each line is
 * wrapped at `maxCharacters`, and the result is capped at `maxLines`.
 */
export function wrapSubtitleText(
  input: string,
  maxCharacters = 42,
  maxLines = 3,
): string[] {
  const normalized = normalizeSubtitleText(input);
  if (!normalized) return [];
  const limit = Math.max(8, maxCharacters);
  const lines: string[] = [];

  for (const rawLine of normalized.split("\n")) {
    let current = "";
    for (const word of rawLine.split(/\s+/)) {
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

  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = kept[maxLines - 1] ?? "";
  kept[maxLines - 1] = truncateLine(last, limit);
  return kept;
}

function truncateLine(value: string, limit: number): string {
  if (value.length <= limit) return value;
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

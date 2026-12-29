import type { PlannedFrameCapture } from "./frame-utils";

const TIMESTAMP_TOKEN = String.raw`(?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3}`;
const TIMESTAMP_LINE = new RegExp(`^\\s*(${TIMESTAMP_TOKEN})\\s*-->\\s*(${TIMESTAMP_TOKEN})(?:\\s+.*)?$`);
const MAX_PLANNED_CUES = 10_000;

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
 * Mirrors the server's sampleTimeMs helper for the phone importer's local
 * decode plan. The server remains authoritative; a mismatch only means that
 * cue falls back to on-demand capture.
 */
export function sampleTimeMsForCue(startMs: number, endMs: number): number {
  const safeStart = Math.max(0, startMs);
  const safeEnd = Math.max(safeStart, endMs);
  const duration = Math.max(0, safeEnd - safeStart);
  const offset = Math.min(1_200, Math.max(250, Math.round(duration * 0.4)));
  const sample = Math.min(safeStart + offset, safeEnd - 50);
  return Math.max(safeStart, sample);
}

/**
 * Predicts the frame timestamps the server will ask for when a new import is
 * created from an SRT document and a sync offset. Only cues with visible text
 * survive the server parser, so we use the same filter here.
 */
export function planSrtFrameCaptures(
  content: string,
  offsetMs: number,
): PlannedFrameCapture[] {
  const offset = Number.isFinite(offsetMs) ? Math.trunc(offsetMs) : 0;
  const normalizedContent = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalizedContent.split(/\n{2,}/);
  const captures: PlannedFrameCapture[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    const lines = block.split("\n");
    const timestampIndex = lines.findIndex((line) => TIMESTAMP_LINE.test(line));
    if (timestampIndex < 0) continue;

    const match = TIMESTAMP_LINE.exec(lines[timestampIndex]!);
    if (!match) continue;
    const startMs = parseTimestamp(match[1]!);
    const endMs = parseTimestamp(match[2]!);
    if (startMs === null || endMs === null || endMs < startMs) continue;
    if (!hasVisibleText(lines.slice(timestampIndex + 1).join("\n"))) continue;

    const shiftedStart = Math.max(0, startMs + offset);
    const shiftedEnd = Math.max(0, endMs + offset);
    if (shiftedEnd <= shiftedStart) continue;

    captures.push({
      sampleTimeMs: sampleTimeMsForCue(shiftedStart, shiftedEnd),
      endMs: shiftedEnd,
    });
    if (captures.length >= MAX_PLANNED_CUES) break;
  }

  return captures;
}

function parseTimestamp(value: string): number | null {
  const [clock, millisecondsPart] = value.replace(",", ".").split(".");
  if (!clock || millisecondsPart === undefined) return null;
  const clockParts = clock.split(":").map(Number);
  if (clockParts.some((part) => !Number.isInteger(part) || part < 0)) return null;

  const milliseconds = Number(millisecondsPart.padEnd(3, "0").slice(0, 3));
  if (!Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 999) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (clockParts.length === 3) {
    hours = clockParts[0]!;
    minutes = clockParts[1]!;
    seconds = clockParts[2]!;
  } else if (clockParts.length === 2) {
    minutes = clockParts[0]!;
    seconds = clockParts[1]!;
  } else {
    return null;
  }
  if (hours > 999 || minutes > 59 || seconds > 59) return null;
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1_000 + milliseconds;
}

function hasVisibleText(raw: string): boolean {
  // Mirror parseSrtDocument's cleanCueText followed by the server's
  // normalizeSubtitleText pass before it drops empty cues.
  const withoutMarkup = raw
    .replace(/\{\\[^}]*}/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "");
  const cleaned = decodeEntities(withoutMarkup).replace(/\u00a0/g, " ");
  const text = cleaned
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  if (!text) return false;

  const normalized = decodeEntities(
    text
      .replace(/\r\n?/g, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-zA-Z][^>]*>/g, "")
      .replace(/\{\\[^}]*}/g, "")
      .replace(/\u00a0/g, " "),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  return normalized.length > 0;
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]+));/gi,
    (match, hex: string | undefined, decimal: string | undefined, named: string | undefined) => {
      if (hex) {
        const codePoint = Number.parseInt(hex, 16);
        return safeCodePoint(codePoint) ?? match;
      }
      if (decimal) {
        const codePoint = Number.parseInt(decimal, 10);
        return safeCodePoint(codePoint) ?? match;
      }
      return named ? NAMED_ENTITIES[named.toLowerCase()] ?? match : match;
    },
  );
}

function safeCodePoint(value: number): string | null {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) return null;
  try {
    return String.fromCodePoint(value);
  } catch {
    return null;
  }
}

export const MAX_SUBTITLE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SUBTITLE_CUES = 10_000;
export const MAX_SUBTITLE_CUE_CHARACTERS = 1_000;
export const MAX_SUBTITLE_CUE_BYTES = 1_800;

export type ParsedSubtitleCue = {
  position: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type ParsedSubtitleDocument = {
  cues: ParsedSubtitleCue[];
  truncated: boolean;
};

export type ParseSrtOptions = {
  /** Maximum number of cues to keep; defaults to MAX_SUBTITLE_CUES. */
  maxCues?: number;
};

const TIMESTAMP_TOKEN = String.raw`(?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3}`;
const TIMESTAMP_LINE = new RegExp(`^\\s*(${TIMESTAMP_TOKEN})\\s*-->\\s*(${TIMESTAMP_TOKEN})(?:\\s+.*)?$`);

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

export function decodeSubtitleFile(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
}

export function parseSrt(content: string): ParsedSubtitleCue[] {
  return parseSrtDocument(content).cues;
}

export function parseSrtDocument(
  content: string,
  options: ParseSrtOptions = {},
): ParsedSubtitleDocument {
  const maxCues = options.maxCues ?? MAX_SUBTITLE_CUES;
  const normalizedContent = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalizedContent.split(/\n{2,}/);
  const cues: ParsedSubtitleCue[] = [];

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

    const text = cleanCueText(lines.slice(timestampIndex + 1).join("\n"));
    if (!text) continue;

    // Reaching the limit only after finding another valid cue means the file
    // has more cues than we accept, not exactly the maximum.
    if (cues.length >= maxCues) {
      return { cues, truncated: true };
    }
    cues.push({
      position: cues.length,
      startMs,
      endMs,
      text: truncateCueText(text),
    });
  }

  return { cues, truncated: false };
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

function cleanCueText(raw: string): string {
  const withoutMarkup = raw
    .replace(/\{\\[^}]*}/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "");
  const decoded = decodeEntities(withoutMarkup).replace(/\u00a0/g, " ");
  return decoded
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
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

function truncateCueText(value: string): string {
  const characterLimited = value.length > MAX_SUBTITLE_CUE_CHARACTERS
    ? value.slice(0, MAX_SUBTITLE_CUE_CHARACTERS)
    : value;
  if (Buffer.byteLength(characterLimited, "utf8") <= MAX_SUBTITLE_CUE_BYTES) return characterLimited;

  const ellipsis = "…";
  const budget = MAX_SUBTITLE_CUE_BYTES - Buffer.byteLength(ellipsis, "utf8");
  let bytes = 0;
  let result = "";
  for (const character of characterLimited) {
    const size = Buffer.byteLength(character, "utf8");
    if (bytes + size > budget) break;
    bytes += size;
    result += character;
  }
  return `${result.trimEnd()}${ellipsis}`;
}

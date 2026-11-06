import type { SubtitleSummary } from "../subtitle-preference";

export const MAX_SRT_BYTES = 10 * 1024 * 1024;

const SRT_TIMESTAMP_LINE = /^\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3})(?:\s+.*)?$/;

/**
 * Lightweight preview parser for the phone importer. The server's subtitle
 * parser remains authoritative; this only powers local warnings before upload.
 */
export function summarizeSrt(content: string): SubtitleSummary {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  let cueCount = 0;
  let firstStartMs: number | null = null;
  let lastStartMs: number | null = null;

  for (const block of blocks) {
    if (!block.trim()) continue;
    const lines = block.split("\n");
    const timestampIndex = lines.findIndex((line) => SRT_TIMESTAMP_LINE.test(line));
    if (timestampIndex < 0) continue;
    const match = SRT_TIMESTAMP_LINE.exec(lines[timestampIndex]);
    if (!match) continue;
    const startMs = parseSrtTimestamp(match[1]);
    const endMs = parseSrtTimestamp(match[2]);
    if (startMs === null || endMs === null || endMs < startMs) continue;

    const text = lines.slice(timestampIndex + 1).join("\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-zA-Z][^>]*>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    cueCount += 1;
    if (firstStartMs === null || startMs < firstStartMs) firstStartMs = startMs;
    if (lastStartMs === null || startMs > lastStartMs) lastStartMs = startMs;
  }

  return { cueCount, firstStartMs, lastStartMs };
}

export function parseSrtTimestamp(value: string): number | null {
  const match = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = Number(match[4].padEnd(3, "0"));
  return ((hours * 60 + minutes) * 60 + seconds) * 1_000 + fraction;
}

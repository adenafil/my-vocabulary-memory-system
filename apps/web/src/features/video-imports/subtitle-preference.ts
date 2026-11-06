import type { VideoSubtitleTrack } from "@/types/api";

const FORCED_TITLE_PATTERN = /\b(forced|signs?|songs?)\b/i;

export type SubtitleSummary = {
  cueCount: number;
  firstStartMs: number | null;
  lastStartMs: number | null;
};

/**
 * Mirrors the recommendation logic in the Termux importer so both clients pick
 * the same subtitle track for the same file.
 */
export function isForcedLike(track: Pick<VideoSubtitleTrack, "forced" | "title">): boolean {
  return track.forced || (track.title !== null && FORCED_TITLE_PATTERN.test(track.title));
}

export function isEnglishTrack(track: Pick<VideoSubtitleTrack, "language">): boolean {
  const language = track.language?.trim().toLowerCase();
  if (!language) return false;
  return language === "en"
    || language === "eng"
    || language === "english"
    || language.startsWith("en-")
    || language.startsWith("en_");
}

export function trackPreferenceScore(track: Pick<VideoSubtitleTrack, "language" | "default">): number {
  return (isEnglishTrack(track) ? 4 : 0) + (track.default ? 2 : 0);
}

export function pickSubtitleTrack(
  tracks: VideoSubtitleTrack[],
  requestedIndex?: number | null,
): VideoSubtitleTrack | null {
  if (requestedIndex !== undefined && requestedIndex !== null) {
    return tracks.find((track) => track.index === requestedIndex) ?? null;
  }

  const candidates = tracks.filter((track) => track.textBased && !isForcedLike(track));
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => {
    const score = trackPreferenceScore(right) - trackPreferenceScore(left);
    return score !== 0 ? score : left.index - right.index;
  })[0] ?? null;
}

/**
 * The Termux importer's sparse/partial heuristic, with the duration check
 * ordered first so a clip under 20 minutes can legitimately have a few cues.
 */
export function isSparseSubtitle(summary: SubtitleSummary, durationMs: number): boolean {
  if (summary.cueCount === 0) return true;
  const durationMinutes = durationMs / 60_000;
  // A clip can legitimately have only a handful of cues.
  if (durationMinutes < 20) return false;
  if (summary.cueCount < 10) return true;
  if (summary.cueCount < durationMinutes) return true;
  if (summary.firstStartMs !== null && summary.firstStartMs > 5 * 60_000) return true;
  if (summary.lastStartMs !== null && summary.lastStartMs < durationMs - 10 * 60_000) return true;
  return false;
}

export function trackLabel(track: VideoSubtitleTrack): string {
  return `#${track.index} · ${track.language ?? "unknown"} · ${track.codec}`
    + (track.title ? ` · ${track.title}` : "")
    + (isForcedLike(track) ? " · forced/partial" : "")
    + (track.default ? " · default" : "")
    + (track.textBased ? "" : " · image only");
}

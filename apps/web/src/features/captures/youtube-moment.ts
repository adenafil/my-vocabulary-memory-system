const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const DEFAULT_WINDOW_MS = 6_000;
const MIN_WINDOW_MS = 1_500;
const LEAD_PADDING_MS = 200;
const TAIL_PADDING_MS = 500;

export type YouTubeMomentSource = {
  sourceUrl?: string | null | undefined;
  subtitleStartMs?: number | null | undefined;
  subtitleEndMs?: number | null | undefined;
  /** False when the source video disallows embedding. */
  playableInEmbed?: boolean | null | undefined;
};

export type YouTubeMoment = {
  videoId: string;
  startMs: number;
  endMs: number;
  /** True when the capture carries subtitle cue timing, not just a bare link. */
  hasCueRange: boolean;
  /**
   * False when the channel owner disallows embedding. Unknown values stay
   * permissive so legacy captures keep trying the normal player.
   */
  playableInEmbed: boolean;
};

/** Reads a YouTube video id from watch, short, embed, live, or shorts URLs. */
export function parseYouTubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "").replace(/^music\./, "");
  if (host === "youtu.be") {
    const [id] = url.pathname.split("/").filter(Boolean);
    return id && VIDEO_ID_PATTERN.test(id) ? id : null;
  }

  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;

  if (url.pathname === "/watch") {
    const id = url.searchParams.get("v");
    return id && VIDEO_ID_PATTERN.test(id) ? id : null;
  }

  const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
  return match?.[1] ?? null;
}

/**
 * True for any capture that came from YouTube, including an image Frame whose
 * source URL has no cue timing. These cards already have a video player, so
 * the looping context reader leaves them alone.
 */
export function isYouTubeCapture(source: { sourceType?: string | null | undefined; sourceUrl?: string | null | undefined }): boolean {
  return source.sourceType?.trim().toLowerCase() === "youtube" || parseYouTubeVideoId(source.sourceUrl) !== null;
}

/**
 * Cue timing is editable only on a single, unmerged YouTube moment. A merged
 * capture owns several folded cues, so its range must keep coming from them.
 */
export function canEditMomentTiming(capture: {
  kind?: string | null | undefined;
  sourceType?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  subtitleStartMs?: number | null | undefined;
  subtitleEndMs?: number | null | undefined;
  frameCount?: number | null | undefined;
  frames?: ReadonlyArray<unknown> | null | undefined;
}): boolean {
  return capture.kind !== "text"
    && isYouTubeCapture(capture)
    && capture.subtitleStartMs !== null
    && capture.subtitleStartMs !== undefined
    && capture.subtitleEndMs !== null
    && capture.subtitleEndMs !== undefined
    && (capture.frameCount ?? 0) <= 1
    && (capture.frames?.length ?? 0) <= 1;
}

/** Parses YouTube's `t` values: `90`, `90s`, `1m30s`, or `1h2m3s`. */
export function parseYouTubeTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1_000;

  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!match || (!match[1] && !match[2] && !match[3])) return null;

  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return ((hours * 3_600) + (minutes * 60) + seconds) * 1_000;
}

function timeFromUrl(value: string | null | undefined): number | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return parseYouTubeTime(url.searchParams.get("t") ?? url.searchParams.get("start"));
  } catch {
    return null;
  }
}

/**
 * Turns a capture's effective source link and subtitle timing into a playable
 * YouTube window. Returns null for non-YouTube sources.
 */
export function resolveYouTubeMoment(source: YouTubeMomentSource): YouTubeMoment | null {
  const videoId = parseYouTubeVideoId(source.sourceUrl);
  if (!videoId) return null;

  const cueStart = source.subtitleStartMs ?? null;
  const cueEnd = source.subtitleEndMs ?? null;
  const hasCueRange = cueStart !== null;
  const baseStart = hasCueRange ? cueStart : timeFromUrl(source.sourceUrl) ?? 0;
  const baseEnd = hasCueRange && cueEnd !== null && cueEnd > baseStart
    ? cueEnd
    : baseStart + DEFAULT_WINDOW_MS;

  const startMs = Math.max(0, baseStart - (hasCueRange ? LEAD_PADDING_MS : 0));
  const endMs = Math.max(startMs + MIN_WINDOW_MS, baseEnd + (hasCueRange ? TAIL_PADDING_MS : 0));

  return {
    videoId,
    startMs,
    endMs,
    hasCueRange,
    playableInEmbed: source.playableInEmbed !== false,
  };
}

/** A canonical watch URL that keeps working outside the embed. */
export function youtubeMomentWatchUrl(moment: YouTubeMoment) {
  return `https://www.youtube.com/watch?v=${moment.videoId}&t=${Math.floor(moment.startMs / 1_000)}s`;
}

export type YouTubeThumbnailQuality = "mqdefault" | "maxresdefault";

/**
 * A lightweight poster for a timestamp-only moment. The saved frame is better
 * when one exists; this thumbnail gives the player something to show while the
 * cue buffers instead of a black rectangle. Large surfaces ask for the HD
 * still and fall back to the medium one when YouTube has no HD thumbnail.
 */
export function youtubeThumbnailUrl(moment: Pick<YouTubeMoment, "videoId">, quality: YouTubeThumbnailQuality = "mqdefault"): string {
  return `https://i.ytimg.com/vi/${moment.videoId}/${quality}.jpg`;
}

/**
 * YouTube's own clock, used on a Moment cover: `03:25` below an hour and
 * `1:02:03` past it. The stored cue time keeps its full `HH:MM:SS` form in the
 * details copy; only the cover chips are shortened.
 */
export function formatMomentTimestamp(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const clock = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
}

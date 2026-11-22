import { parseSrtDocument } from "../subtitle-imports/subtitle-parser";
import { normalizeSubtitleText, type VideoCue } from "./video-subtitle";

/** Long podcasts can produce more cues than an uploaded SRT is allowed to. */
export const MAX_YOUTUBE_CUES = 20_000;

export type YouTubeCaptionOrigin = "manual" | "auto";

export type YouTubeCaptionTrack = {
  /** The exact yt-dlp language key, for example `en-US`. */
  language: string;
  name: string | null;
  origin: YouTubeCaptionOrigin;
  formats: string[];
};

export type YouTubeCaptionCue = VideoCue;

export type CleanedYouTubeCaptions = {
  cues: YouTubeCaptionCue[];
  soundCueCount: number;
  duplicateCueCount: number;
};

export type RawYouTubeCaption = {
  ext?: string;
  name?: string;
  [key: string]: unknown;
};

export type RawYouTubeCaptionMap = Record<string, RawYouTubeCaption[]>;

const LANGUAGE_PRIORITY = ["en-orig", "en", "en-us", "en-gb", "en-au", "en-ca", "en-nz", "en-ie", "en-in"];

/**
 * English keys are either plain (`en`, `en-US`) or the original ASR key
 * `en-orig`. YouTube's translated automatic tracks use keys such as `en-en-US`
 * or `id-en-US`; those never match, so v1 cannot silently import a translation.
 * When a video also exposes translations under `en`, yt-dlp can pick one of
 * those and YouTube answers with HTTP 429. The `en-orig` key always points at
 * the original English ASR track, so it is the safest default.
 */
export function isEnglishCaptionLanguage(language: string): boolean {
  const normalized = language.trim().toLocaleLowerCase("en-US").replace(/_/g, "-");
  if (!normalized) return false;
  const parts = normalized.split("-");
  if (parts[0] !== "en") return false;
  if (parts.length === 1) return true;
  if (parts.length > 2) return false;
  const region = parts[1] ?? "";
  return region === "orig" || /^[a-z]{2}$/.test(region);
}

export function collectEnglishCaptionTracks(
  subtitles: RawYouTubeCaptionMap | null | undefined,
  automaticCaptions: RawYouTubeCaptionMap | null | undefined,
): YouTubeCaptionTrack[] {
  const manual = collectTracks(subtitles, "manual");
  const auto = collectTracks(automaticCaptions, "auto");
  return [...manual, ...auto];
}

function collectTracks(
  map: RawYouTubeCaptionMap | null | undefined,
  origin: YouTubeCaptionOrigin,
): YouTubeCaptionTrack[] {
  if (!map) return [];
  const tracks: YouTubeCaptionTrack[] = [];
  for (const [language, formats] of Object.entries(map)) {
    if (!isEnglishCaptionLanguage(language)) continue;
    const normalizedFormats = Array.isArray(formats)
      ? formats.map((format) => ({
          ext: typeof format?.ext === "string" ? format.ext.toLowerCase() : "",
          name: typeof format?.name === "string" ? format.name : null,
        }))
      : [];
    if (normalizedFormats.length === 0) continue;
    tracks.push({
      language,
      name: normalizedFormats.find((format) => format.name)?.name ?? null,
      origin,
      formats: [...new Set(normalizedFormats.map((format) => format.ext).filter(Boolean))],
    });
  }
  return tracks.sort((left, right) => {
    const preference = languageScore(left.language) - languageScore(right.language);
    return preference !== 0
      ? preference
      : left.language.localeCompare(right.language, "en-US");
  });
}

function languageScore(language: string): number {
  const normalized = language.toLocaleLowerCase("en-US").replace(/_/g, "-");
  const index = LANGUAGE_PRIORITY.indexOf(normalized);
  return index < 0 ? LANGUAGE_PRIORITY.length + 1 : index;
}

/** The original English ASR track, present when YouTube also offers translations. */
export function isOriginalEnglishCaption(language: string): boolean {
  return language.trim().toLocaleLowerCase("en-US") === "en-orig";
}

export function pickEnglishCaptionTrack(
  tracks: readonly YouTubeCaptionTrack[],
  preferred?: { language?: string | null; origin?: YouTubeCaptionOrigin | null },
): YouTubeCaptionTrack | null {
  const language = preferred?.language?.trim().toLocaleLowerCase("en-US");
  const origin = preferred?.origin ?? null;

  if (language) {
    const exact = tracks.find((track) =>
      track.language.toLocaleLowerCase("en-US") === language
      && (!origin || track.origin === origin)
    );
    if (exact) return exact;
    if (origin) return null;
    return tracks.find((track) => track.language.toLocaleLowerCase("en-US") === language) ?? null;
  }

  if (origin) {
    const matching = tracks.filter((track) => track.origin === origin);
    if (origin === "auto") {
      return matching.find((track) => isOriginalEnglishCaption(track.language))
        ?? matching[0]
        ?? null;
    }
    return matching[0] ?? null;
  }

  return tracks.find((track) => track.origin === "manual")
    ?? tracks.find((track) => track.origin === "auto" && isOriginalEnglishCaption(track.language))
    ?? tracks.find((track) => track.origin === "auto")
    ?? null;
}

/**
 * Candidate order for inspection and downloads: the preferred track first, then
 * creator captions, then the original English auto track, then the remaining
 * auto tracks. A rate-limited translated track therefore cannot block a video
 * whose original English track is still available.
 */
export function orderEnglishCaptionTracks(
  tracks: readonly YouTubeCaptionTrack[],
  preferred?: { language?: string | null; origin?: YouTubeCaptionOrigin | null },
): YouTubeCaptionTrack[] {
  const selected = pickEnglishCaptionTrack(tracks, preferred);
  if (!selected) return [];
  const origin = preferred?.origin ?? null;
  // An explicit origin is part of the request: never silently switch between
  // creator captions and auto captions while retrying.
  const candidates = origin ? tracks.filter((track) => track.origin === origin) : tracks;
  const remaining = candidates.filter((track) => track !== selected);
  return [
    selected,
    ...remaining.filter((track) => track.origin === "manual"),
    ...remaining.filter((track) => track.origin === "auto" && isOriginalEnglishCaption(track.language)),
    ...remaining.filter((track) => track.origin === "auto" && !isOriginalEnglishCaption(track.language)),
  ];
}

/**
 * Auto captions commonly repeat the tail of the previous cue. The cleaning
 * never rewrites wording: it only drops exact duplicates and removes a shared
 * word run that clearly repeats across the cue boundary.
 */
export function cleanYouTubeCaptions(
  srt: string,
  origin: YouTubeCaptionOrigin,
): CleanedYouTubeCaptions {
  const parsed = parseSrtDocument(srt, { maxCues: MAX_YOUTUBE_CUES });
  if (parsed.truncated) {
    throw new Error(`YOUTUBE_TOO_MANY_CUES: The track has more than ${MAX_YOUTUBE_CUES} cues.`);
  }

  const cues: YouTubeCaptionCue[] = [];
  let previousText = "";
  let soundCueCount = 0;
  let duplicateCueCount = 0;

  for (const cue of parsed.cues) {
    let text = normalizeSubtitleText(cue.text);
    if (!text) continue;
    if (isSoundOnlyCue(text)) {
      soundCueCount += 1;
      continue;
    }
    if (origin === "auto") {
      const deduped = dedupeRollingText(previousText, text);
      if (!deduped) {
        duplicateCueCount += 1;
        continue;
      }
      if (deduped !== text) duplicateCueCount += 1;
      text = deduped;
    }
    if (cue.endMs <= cue.startMs) continue;
    cues.push({
      position: cues.length,
      startMs: cue.startMs,
      endMs: cue.endMs,
      text,
    });
    previousText = text;
  }

  if (cues.length > MAX_YOUTUBE_CUES) {
    throw new Error(`YOUTUBE_TOO_MANY_CUES: The track has more than ${MAX_YOUTUBE_CUES} cues.`);
  }
  return { cues, soundCueCount, duplicateCueCount };
}

function isSoundOnlyCue(text: string): boolean {
  const withoutTags = text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/♪+/g, " ")
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, "")
    .trim();
  return !/[\p{L}\p{N}]/u.test(withoutTags);
}

function dedupeRollingText(previousText: string, currentText: string): string {
  const previous = words(previousText);
  const current = words(currentText);
  if (previous.length === 0 || current.length === 0) return currentText;
  if (keys(previous).join(" ") === keys(current).join(" ")) return "";

  const maximum = Math.min(previous.length, current.length, 8);
  let overlap = 0;
  for (let size = maximum; size >= 1; size -= 1) {
    const previousTail = keys(previous.slice(-size)).join(" ");
    const currentHead = keys(current.slice(0, size)).join(" ");
    if (previousTail && previousTail === currentHead) {
      overlap = size;
      break;
    }
  }

  // A single shared word ("the", "I") is ordinary language. Two shared words
  // are only treated as a rolling duplicate in a short cue, where the repeat
  // would otherwise make up most of the frame.
  if (overlap < 3 && !(overlap === 2 && current.length <= 6)) return currentText;
  const remaining = current.slice(overlap);
  return remaining.join(" ").trim();
}

function words(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

function keys(value: string[]): string[] {
  return value.map((word) => word.toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, ""));
}

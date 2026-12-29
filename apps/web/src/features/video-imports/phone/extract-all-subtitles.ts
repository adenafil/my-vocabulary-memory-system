import type { VideoSubtitleTrack } from "@/types/api";
import type { SubtitleSummary } from "../subtitle-preference";
import {
  extractEmbeddedSrt,
  listEmbeddedTracks,
  type SubtitleEngineProgress,
} from "./embedded-subtitles";
import { summarizeSrt } from "./srt-summary";
import { createZip } from "./zip";

export type ExtractedSubtitleFile = {
  track: VideoSubtitleTrack;
  filename: string;
  text: string;
  summary: SubtitleSummary;
};

export type SkippedSubtitleTrack = {
  track: VideoSubtitleTrack;
  message: string;
};

export type ExtractAllSubtitlesResult = {
  files: ExtractedSubtitleFile[];
  skipped: SkippedSubtitleTrack[];
};

export type ExtractAllSubtitlesProgress =
  | { phase: "listing"; progress: SubtitleEngineProgress }
  | {
    phase: "extracting";
    track: VideoSubtitleTrack;
    completed: number;
    total: number;
    progress: SubtitleEngineProgress;
  };

/**
 * Extracts every text subtitle track from a film. Image-based tracks are
 * reported as skipped so one unsupported track never blocks the rest.
 */
export async function extractAllSubtitles(
  file: File,
  onProgress?: (progress: ExtractAllSubtitlesProgress) => void,
): Promise<ExtractAllSubtitlesResult> {
  const tracks = await listEmbeddedTracks(file, (progress) => {
    onProgress?.({ phase: "listing", progress });
  });
  const textTracks = tracks.filter((track) => track.textBased);
  const skipped: SkippedSubtitleTrack[] = tracks
    .filter((track) => !track.textBased)
    .map((track) => ({ track, message: "Image-based subtitle track; skipped." }));
  const files: ExtractedSubtitleFile[] = [];

  for (const [position, track] of textTracks.entries()) {
    const report = (progress: SubtitleEngineProgress) => {
      onProgress?.({
        phase: "extracting",
        track,
        completed: position,
        total: textTracks.length,
        progress,
      });
    };
    report({ phase: "probing" });
    try {
      const result = await extractEmbeddedSrt(file, track.index, report);
      const summary = summarizeSrt(result.text);
      if (summary.cueCount === 0) throw new Error("No usable cues were found.");
      files.push({
        track,
        filename: subtitleFileName(file.name, track),
        text: result.text,
        summary,
      });
    } catch (error) {
      skipped.push({
        track,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { files, skipped };
}

export function subtitleFileName(filmName: string, track: VideoSubtitleTrack): string {
  const base = safeFilePart(filmName.replace(/\.[^.]+$/, ""), "film");
  const language = safeFilePart(track.language ?? "", "und").toLowerCase();
  return `${base}.track${track.index}.${language}.srt`;
}

export function subtitleZipName(filmName: string): string {
  return `${safeFilePart(filmName.replace(/\.[^.]+$/, ""), "film")}.subtitles.zip`;
}

export function buildSubtitleZip(files: ExtractedSubtitleFile[]): Uint8Array<ArrayBuffer> {
  return createZip(files.map((file) => ({ name: file.filename, data: file.text })));
}

function safeFilePart(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .trim();
  return cleaned || fallback;
}

import type { VideoSubtitleTrack } from "@/types/api";
import type { SubtitleSummary } from "../subtitle-preference";
import {
  extractEmbeddedSrts,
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

  if (textTracks.length > 0) {
    const firstTrack = textTracks[0]!;
    onProgress?.({
      phase: "extracting",
      track: firstTrack,
      completed: 0,
      total: textTracks.length,
      progress: { phase: "probing" },
    });
    const outcomes = await extractEmbeddedSrts(
      file,
      textTracks.map((track) => track.index),
      (progress) => {
        onProgress?.({
          phase: "extracting",
          track: firstTrack,
          completed: 0,
          total: textTracks.length,
          progress: {
            phase: "extracting",
            ratio: progress.ratio,
            cueCount: progress.cueCounts.get(firstTrack.index) ?? 0,
          },
        });
      },
    );

    for (const [position, track] of textTracks.entries()) {
      const report = (cueCount: number) => {
        onProgress?.({
          phase: "extracting",
          track,
          completed: position,
          total: textTracks.length,
          progress: { phase: "extracting", ratio: 1, cueCount },
        });
      };
      const outcome = outcomes.get(track.index);
      if (!outcome || outcome.kind !== "srt") {
        const message = outcome?.kind === "failed"
          ? outcome.message
          : "No usable cues were found.";
        skipped.push({ track, message });
        report(0);
        continue;
      }
      const summary = summarizeSrt(outcome.text);
      if (summary.cueCount === 0) {
        skipped.push({ track, message: "No usable cues were found." });
        report(0);
        continue;
      }
      files.push({
        track,
        filename: subtitleFileName(file.name, track),
        text: outcome.text,
        summary,
      });
      report(summary.cueCount);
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

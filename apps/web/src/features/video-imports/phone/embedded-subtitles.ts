import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";
import classWorkerURL from "@ffmpeg/ffmpeg/worker?worker&url";
import type { VideoSubtitleTrack } from "@/types/api";
import { extractMkvSubtitleSrt, extractMkvSubtitleTracksSrt, listMkvSubtitleTracks } from "./mkv-subtitles";
import { summarizeSrt } from "./srt-summary";

/**
 * ffmpeg-core is about 33.1 MiB, which is above Cloudflare Pages' 25 MiB
 * per-file limit. Production serves it from the API origin through Caddy and
 * VITE_FFMPEG_CORE_URL; development falls back to jsDelivr at the pinned
 * version that matches @ffmpeg/ffmpeg.
 *
 * The ESM build is required: @ffmpeg/ffmpeg creates a module worker, which
 * cannot load the UMD core with importScripts().
 */
const DEFAULT_CORE_BASE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm";
const OUTPUT_DIR = "/wordkeep-out";

const TEXT_SUBTITLE_CODECS = new Set([
  "subrip",
  "srt",
  "ass",
  "ssa",
  "mov_text",
  "webvtt",
  "text",
  "hdmv_text_subtitle",
  "kate",
]);

export type SubtitleEngineProgress =
  | { phase: "downloading"; loadedBytes: number; totalBytes: number | null }
  | { phase: "probing" }
  | { phase: "extracting"; ratio: number | null; cueCount: number | null };

export type EmbeddedSubtitleErrorCode =
  | "ENGINE_LOAD_FAILED"
  | "SUBTITLE_READ_FAILED"
  | "SUBTITLE_NOT_TEXT"
  | "SUBTITLE_EMPTY";

export type EmbeddedSrtBatchProgress = {
  ratio: number | null;
  cueCounts: ReadonlyMap<number, number>;
};

export type EmbeddedSubtitleOutcome =
  | { kind: "srt"; text: string; filename: string }
  | { kind: "image" }
  | { kind: "failed"; message: string };

export class EmbeddedSubtitleError extends Error {
  constructor(
    readonly code: EmbeddedSubtitleErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "EmbeddedSubtitleError";
  }
}

let enginePromise: Promise<FFmpeg> | null = null;
let operationQueue: Promise<unknown> = Promise.resolve();

export async function listEmbeddedTracks(
  file: File,
  onProgress?: (progress: SubtitleEngineProgress) => void,
): Promise<VideoSubtitleTrack[]> {
  // Matroska/WebM can be read directly: the track table is small and the
  // subtitle frames can be picked out without demuxing video or audio.
  const direct = await listMkvSubtitleTracks(file, onProgress);
  if (direct !== null) return direct;

  return withMountedFile(file, onProgress, async (ffmpeg, inputPath) => {
    onProgress?.({ phase: "probing" });
    const probePath = `${OUTPUT_DIR}/probe-${crypto.randomUUID()}.json`;
    let exitCode = -1;

    try {
      exitCode = await ffmpeg.ffprobe([
        "-v", "error",
        "-show_entries",
        "stream=index,codec_type,codec_name:stream_tags=language,title:stream_disposition=default,forced",
        "-of", "json",
        inputPath,
        "-o", probePath,
      ]);

      // The JSON report is the source of truth: @ffmpeg/core 0.13.0 returns 0
      // from ffprobe on success, while older releases returned -1 even when
      // they wrote the report.
      const raw = await ffmpeg.readFile(probePath, "utf8");
      const parsed = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)) as {
        streams?: Array<{
          index?: number;
          codec_type?: string;
          codec_name?: string;
          tags?: { language?: string; title?: string };
          disposition?: { default?: number; forced?: number };
        }>;
      };
      return (parsed.streams ?? [])
        .filter((stream) => stream.codec_type === "subtitle" && typeof stream.index === "number")
        .map((stream) => {
          const codec = (stream.codec_name ?? "unknown").toLowerCase();
          return {
            index: stream.index as number,
            codec,
            language: stream.tags?.language?.trim() || null,
            title: stream.tags?.title?.trim() || null,
            textBased: TEXT_SUBTITLE_CODECS.has(codec),
            forced: stream.disposition?.forced === 1,
            default: stream.disposition?.default === 1,
          } satisfies VideoSubtitleTrack;
        });
    } catch (error) {
      throw new EmbeddedSubtitleError(
        "SUBTITLE_READ_FAILED",
        `The subtitle tracks could not be read from this file. ffprobe exited with code ${exitCode}.`,
        { cause: error },
      );
    } finally {
      await ffmpeg.deleteFile(probePath).catch(() => undefined);
    }
  });
}

/**
 * Extracts several text tracks from one Matroska pass. Tracks the direct
 * reader cannot handle still fall back to ffmpeg.wasm individually, so one
 * unsupported track never blocks the rest.
 */
export async function extractEmbeddedSrts(
  file: File,
  trackIndices: readonly number[],
  onProgress?: (progress: EmbeddedSrtBatchProgress) => void,
): Promise<Map<number, EmbeddedSubtitleOutcome>> {
  const direct = await extractMkvSubtitleTracksSrt(file, trackIndices, (progress) => {
    if (progress.phase === "extracting") {
      onProgress?.({ ratio: progress.ratio, cueCounts: progress.cueCounts });
    }
  });
  const outcomes = new Map<number, EmbeddedSubtitleOutcome>();

  for (const [trackIndex, result] of direct) {
    if (result.kind === "srt") {
      if (summarizeSrt(result.text).cueCount === 0) {
        outcomes.set(trackIndex, {
          kind: "failed",
          message: "This subtitle track did not produce any usable cues. Choose another track or an external SRT.",
        });
      } else {
        outcomes.set(trackIndex, {
          kind: "srt",
          text: result.text,
          filename: `${file.name.replace(/\.[^.]+$/, "")}.srt`,
        });
      }
      continue;
    }
    if (result.kind === "image") {
      outcomes.set(trackIndex, { kind: "image" });
      continue;
    }

    try {
      const fallback = await extractEmbeddedSrt(file, trackIndex);
      outcomes.set(trackIndex, {
        kind: "srt",
        text: fallback.text,
        filename: fallback.filename,
      });
    } catch (error) {
      outcomes.set(trackIndex, {
        kind: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return outcomes;
}

export async function extractEmbeddedSrt(
  file: File,
  trackIndex: number,
  onProgress?: (progress: SubtitleEngineProgress) => void,
): Promise<{ text: string; filename: string }> {
  const direct = await extractMkvSubtitleSrt(file, trackIndex, onProgress);
  if (direct?.kind === "image") {
    throw new EmbeddedSubtitleError(
      "SUBTITLE_NOT_TEXT",
      "This subtitle track is image-based (for example PGS or VobSub). Choose an external SRT instead.",
    );
  }
  if (direct?.kind === "srt") {
    if (summarizeSrt(direct.text).cueCount === 0) {
      throw new EmbeddedSubtitleError(
        "SUBTITLE_EMPTY",
        "This subtitle track did not produce any usable cues. Choose another track or an external SRT.",
      );
    }
    return { text: direct.text, filename: direct.filename };
  }

  return withMountedFile(file, onProgress, async (ffmpeg, inputPath) => {
    const outputPath = `${OUTPUT_DIR}/track-${trackIndex}-${crypto.randomUUID()}.srt`;
    onProgress?.({ phase: "extracting", ratio: null, cueCount: null });

    // The progress event is only a best-effort hint. Some ffmpeg.wasm builds
    // do not emit it for subtitle extraction, so the panel keeps a live timer.
    const reportProgress = ({ progress }: { progress: number }) => {
      if (!Number.isFinite(progress)) return;
      onProgress?.({
        phase: "extracting",
        ratio: Math.min(1, Math.max(0, progress)),
        cueCount: null,
      });
    };
    ffmpeg.on("progress", reportProgress);

    let exitCode: number;
    try {
      exitCode = await ffmpeg.exec([
        "-v", "error",
        "-i", inputPath,
        "-map", `0:${trackIndex}`,
        "-c:s", "srt",
        outputPath,
      ]);
    } finally {
      ffmpeg.off("progress", reportProgress);
    }

    if (exitCode !== 0) {
      throw new EmbeddedSubtitleError(
        "SUBTITLE_NOT_TEXT",
        "This subtitle track is image-based (for example PGS or VobSub). Choose an external SRT instead.",
      );
    }

    try {
      const raw = await ffmpeg.readFile(outputPath, "utf8");
      const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
      if (summarizeSrt(text).cueCount === 0) {
        throw new EmbeddedSubtitleError(
          "SUBTITLE_EMPTY",
          "This subtitle track did not produce any usable cues. Choose another track or an external SRT.",
        );
      }
      return {
        text,
        filename: `${file.name.replace(/\.[^.]+$/, "")}.srt`,
      };
    } finally {
      await ffmpeg.deleteFile(outputPath).catch(() => undefined);
    }
  });
}

/** Frees the WASM worker. Call this when the import dialog closes. */
export async function disposeSubtitleEngine(): Promise<void> {
  const current = enginePromise;
  enginePromise = null;
  if (!current) return;
  try {
    (await current).terminate();
  } catch {
    // The worker may already be gone after a failed load.
  }
}

async function withMountedFile<T>(
  file: File,
  onProgress: ((progress: SubtitleEngineProgress) => void) | undefined,
  action: (ffmpeg: FFmpeg, inputPath: string) => Promise<T>,
): Promise<T> {
  const run = operationQueue.then(async () => {
    const ffmpeg = await getEngine(onProgress);
    const mountDir = `/wordkeep-${crypto.randomUUID()}`;
    await ffmpeg.createDir(mountDir).catch(() => undefined);
    await ffmpeg.createDir(OUTPUT_DIR).catch(() => undefined);
    await ffmpeg.mount(FFFSType.WORKERFS, { files: [file] }, mountDir);
    try {
      return await action(ffmpeg, `${mountDir}/${file.name}`);
    } finally {
      await ffmpeg.unmount(mountDir).catch(() => undefined);
      await ffmpeg.deleteDir(mountDir).catch(() => undefined);
    }
  });

  operationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function getEngine(
  onProgress?: (progress: SubtitleEngineProgress) => void,
): Promise<FFmpeg> {
  if (!enginePromise) {
    enginePromise = createEngine(onProgress).catch((error) => {
      enginePromise = null;
      const detail = error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "";
      throw new EmbeddedSubtitleError(
        "ENGINE_LOAD_FAILED",
        detail
          ? `The subtitle engine could not be loaded. Check your connection and try again. Details: ${detail}`
          : "The subtitle engine could not be loaded. Check your connection and try again.",
        { cause: error },
      );
    });
  }
  return enginePromise;
}

async function createEngine(
  onProgress?: (progress: SubtitleEngineProgress) => void,
): Promise<FFmpeg> {
  const coreBase = (import.meta.env.VITE_FFMPEG_CORE_URL || DEFAULT_CORE_BASE).replace(/\/+$/, "");
  const progress = { coreLoaded: 0, coreTotal: 0, wasmLoaded: 0, wasmTotal: 0 };
  const report = () => {
    const totalBytes = progress.coreTotal + progress.wasmTotal;
    onProgress?.({
      phase: "downloading",
      loadedBytes: progress.coreLoaded + progress.wasmLoaded,
      totalBytes: totalBytes > 0 ? totalBytes : null,
    });
  };

  // The URLs are only needed while the worker loads and instantiates the
  // core. Revoking them afterwards avoids pinning roughly 33 MB for every
  // dialog session.
  const coreURL = await fetchAsBlobUrl(
    `${coreBase}/ffmpeg-core.js`,
    "text/javascript",
    (loaded, total) => {
      progress.coreLoaded = loaded;
      progress.coreTotal = total ?? 0;
      report();
    },
  );
  let wasmURL: string | null = null;
  try {
    wasmURL = await fetchAsBlobUrl(
      `${coreBase}/ffmpeg-core.wasm`,
      "application/wasm",
      (loaded, total) => {
        progress.wasmLoaded = loaded;
        progress.wasmTotal = total ?? 0;
        report();
      },
    );

    const ffmpeg = new FFmpeg();
    await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });
    return ffmpeg;
  } finally {
    URL.revokeObjectURL(coreURL);
    if (wasmURL) URL.revokeObjectURL(wasmURL);
  }
}

async function fetchAsBlobUrl(
  url: string,
  contentType: string,
  onProgress: (loaded: number, total: number | null) => void,
): Promise<string> {
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) {
    throw new Error(`Cannot download ${url}: ${response.status} ${response.statusText}`);
  }

  const total = Number(response.headers.get("content-length") ?? 0) || null;
  if (!response.body) {
    const bytes = await response.arrayBuffer();
    onProgress(bytes.byteLength, total);
    return URL.createObjectURL(new Blob([bytes], { type: contentType }));
  }

  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress(loaded, total);
  }
  return URL.createObjectURL(new Blob(chunks, { type: contentType }));
}

import { captureObjectKey } from "../../infrastructure/storage/storage-keys";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureRepository } from "../captures/capture.repository";
import { deleteMediaObjectOrQueue } from "../captures/media-deletion";
import { MAX_SUBTITLE_CUES, parseSrtDocument } from "../subtitle-imports/subtitle-parser";
import { VideoInboxError, type VideoSourceStore } from "./video-file-inbox";
import {
  extractFramePng,
  extractSubtitleTrack,
  pickSubtitleTrack,
  probeVideo,
  type VideoProbe,
} from "./video-frame-extractor";
import { frameMaximumDimension, renderVideoFrame } from "./video-frame-renderer";
import {
  applyCueOffset,
  normalizeSubtitleText,
  sampleTimeMs,
} from "./video-subtitle";
import type {
  NewVideoCue,
  VideoImportRecord,
  VideoImportRepository,
  VideoImportStatus,
} from "./video-import.repository";
import { YouTubeError, type YouTubeSource } from "./youtube-client";

const MAX_VIDEO_WIDTH = 1_920;
const MAX_VIDEO_HEIGHT = 1_080;
const ACTIVE_IMPORT_STATUSES: ReadonlySet<VideoImportStatus> = new Set([
  "queued",
  "preparing",
  "processing",
]);
const DEFAULT_CANCEL_POLL_MS = 5_000;

export type VideoImportWorkerDependencies = {
  repository: VideoImportRepository;
  storage: Pick<ObjectStorage, "put" | "delete">;
  inbox: VideoSourceStore;
  deletionJobs: Pick<CaptureRepository, "createDeletionJobs">;
  youtube?: YouTubeSource;
  probe?: typeof probeVideo;
  extractSubtitle?: typeof extractSubtitleTrack;
  extractFrame?: typeof extractFramePng;
  renderFrame?: typeof renderVideoFrame;
};

export type VideoImportWorkerOptions = {
  /** Maximum number of imports to process in this run. */
  limit: number;
  paceMs: number;
  maxRuntimeMs?: number;
  keepSource?: boolean;
  /** Process one specific import instead of the oldest active one. */
  importId?: string;
  /** Only process imports marked by the owner's Run now request. */
  requestedOnly?: boolean;
  /** How often to check for a cancel while yt-dlp is downloading. */
  cancelPollMs?: number;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  onProgress?: (event: VideoImportProgress) => void;
  onLog?: (message: string) => void;
};

export type VideoImportProgress = {
  importId: string;
  cueId: string;
  processedCues: number;
  totalCues: number;
  failed: boolean;
  position: number;
};

export type VideoImportWorkerReport = {
  processedCues: number;
  completedImports: number;
  failedImports: number;
  failedCues: number;
  stoppedByRuntime: boolean;
};

type ImportOutcome =
  | { status: "completed"; processed: number; failed: number }
  | { status: "failed"; processed: number; failed: number; message: string }
  | { status: "canceled"; processed: number; failed: number }
  | { status: "stopped"; processed: number; failed: number };

export class VideoImportWorker {
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly probe: typeof probeVideo;
  private readonly extractSubtitle: typeof extractSubtitleTrack;
  private readonly extractFrame: typeof extractFramePng;
  private readonly renderFrame: typeof renderVideoFrame;

  constructor(
    private readonly dependencies: VideoImportWorkerDependencies,
    private readonly options: VideoImportWorkerOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.probe = dependencies.probe ?? probeVideo;
    this.extractSubtitle = dependencies.extractSubtitle ?? extractSubtitleTrack;
    this.extractFrame = dependencies.extractFrame ?? extractFramePng;
    this.renderFrame = dependencies.renderFrame ?? renderVideoFrame;
  }

  async run(): Promise<VideoImportWorkerReport> {
    const startedAt = this.now();
    const deadline = this.options.maxRuntimeMs === undefined
      ? null
      : startedAt + this.options.maxRuntimeMs;
    let processedCues = 0;
    let completedImports = 0;
    let failedImports = 0;
    let failedCues = 0;
    let stoppedByRuntime = false;

    const repaired = await this.dependencies.repository.resetInterruptedCues();
    if (repaired > 0) this.log(`Recovered ${repaired} interrupted cue${repaired === 1 ? "" : "s"}.`);

    for (let index = 0; index < this.options.limit; index += 1) {
      if (deadline !== null && this.now() >= deadline) {
        stoppedByRuntime = true;
        break;
      }

      const record = this.options.importId
        ? await this.dependencies.repository.findById(this.options.importId)
        : await this.dependencies.repository.findNextActive({
            requestedOnly: this.options.requestedOnly === true,
          });
      if (!record) break;

      this.log(`Processing ${record.sourceFilename} (${record.id}).`);
      const outcome = await this.processImport(record, deadline);
      processedCues += outcome.processed;
      failedCues += outcome.failed;
      if (outcome.status === "completed") completedImports += 1;
      if (outcome.status === "failed") {
        failedImports += 1;
        this.log(`Import ${record.id} failed: ${outcome.message}`);
      }
      if (outcome.status === "canceled") {
        this.log(`Import ${record.id} was canceled.`);
      }
      if (outcome.status !== "completed") {
        await this.discardCanceledYouTubeSource(record);
      }
      if (outcome.status === "stopped") {
        stoppedByRuntime = true;
        break;
      }
      if (this.options.importId) break;
    }

    return { processedCues, completedImports, failedImports, failedCues, stoppedByRuntime };
  }

  private async processImport(record: VideoImportRecord, deadline: number | null): Promise<ImportOutcome> {
    // A timestamp-only YouTube import never downloads a video or renders a
    // frame. It is a single metadata transaction, so the deadline does not
    // need to interrupt it.
    if (record.sourceKind === "youtube_url" && !record.captureFrames) {
      return this.processMomentImport(record);
    }

    let prepared = record;
    if (record.totalCues === 0) {
      if (record.subtitleSource === "youtube") {
        // Watch the row while yt-dlp runs so a cancel stops the download
        // instead of letting it finish against an import nobody owns.
        const controller = new AbortController();
        const stopWatching = this.watchForCancel(record.id, controller);
        try {
          const youtube = this.requireYouTube();
          const downloaded = await youtube.prepare(record, { signal: controller.signal });
          // A cancel can still land between the download finishing and this
          // write. Do not stamp the download onto a canceled row or build cues
          // for an import nobody owns; the caller removes the work folder.
          const recorded = await this.dependencies.repository.markDownloaded(record.id, {
            filename: downloaded.filename,
            sizeBytes: downloaded.sizeBytes,
          });
          if (!recorded) return { status: "canceled", processed: 0, failed: 0 };
          const result = await this.dependencies.repository.prepare(record.id, downloaded.cues);
          if (result.status === "inactive") return { status: "canceled", processed: 0, failed: 0 };
          this.log(`Prepared ${result.totalCues} cues from YouTube captions.`);
        } catch (error) {
          if (error instanceof YouTubeError && error.code === "YOUTUBE_CANCELED") {
            return { status: "canceled", processed: 0, failed: 0 };
          }
          const message = describeError(error);
          await this.dependencies.repository.markFailed(record.id, message);
          return { status: "failed", processed: 0, failed: 0, message };
        } finally {
          stopWatching();
        }
        const refreshed = await this.dependencies.repository.findById(record.id);
        if (!refreshed) return { status: "failed", processed: 0, failed: 0, message: "Import disappeared." };
        prepared = refreshed;
      } else if (record.subtitleSource !== "embedded") {
        const message = "VIDEO_IMPORT_NO_CUES: The import has no subtitle cues.";
        await this.dependencies.repository.markFailed(record.id, message);
        return { status: "failed", processed: 0, failed: 0, message };
      } else {
        try {
          const cues = await this.buildCues(record);
          const result = await this.dependencies.repository.prepare(record.id, cues);
          if (result.status === "inactive") return { status: "canceled", processed: 0, failed: 0 };
          this.log(`Prepared ${result.totalCues} cues.`);
        } catch (error) {
          const message = describeError(error);
          await this.dependencies.repository.markFailed(record.id, message);
          return { status: "failed", processed: 0, failed: 0, message };
        }
        const refreshed = await this.dependencies.repository.findById(record.id);
        if (!refreshed) return { status: "failed", processed: 0, failed: 0, message: "Import disappeared." };
        prepared = refreshed;
      }
    }

    let processed = 0;
    let failed = 0;

    while (true) {
      if (deadline !== null && this.now() >= deadline) {
        return { status: "stopped", processed, failed };
      }

      const claimed = await this.dependencies.repository.claimNextCue(prepared.id);
      if (claimed === "done") {
        const final = await this.dependencies.repository.finalize(prepared.id);
        if (!final) return { status: "failed", processed, failed, message: "Import disappeared." };
        if (final.status === "failed") {
          return { status: "failed", processed, failed, message: final.errorMessage ?? "Import failed." };
        }
        if (final.status === "canceled") return { status: "canceled", processed, failed };
        if (final.status !== "completed") {
          const message = "VIDEO_IMPORT_INCOMPLETE: No pending cues remain but the import is not complete.";
          await this.dependencies.repository.markFailed(final.id, message);
          return { status: "failed", processed, failed, message };
        }
        await this.cleanupSourceIfDone(final);
        return { status: "completed", processed, failed };
      }
      if (claimed === "inactive") return { status: "canceled", processed, failed };

      const { cue } = claimed;
      let cueFailed = false;
      try {
        if (await this.dependencies.repository.captureExists(cue.id)) {
          const result = await this.dependencies.repository.recordExistingCapture(prepared.id, cue.id);
          if (result.status === "inactive") return { status: "canceled", processed, failed };
        } else {
          const frame = await this.renderAndStore(prepared, cue);
          const result = await this.dependencies.repository.recordCapture({
            importId: prepared.id,
            cueId: cue.id,
            objectKey: frame.objectKey,
            originalFilename: frameFilename(prepared.sourceFilename, cue.position),
            byteSize: frame.byteSize,
            width: frame.width,
            height: frame.height,
          });
          if (result.status === "inactive") {
            await this.deleteObjectQuietly(frame.objectKey);
            return { status: "canceled", processed, failed };
          }
        }
      } catch (error) {
        cueFailed = true;
        failed += 1;
        const message = describeError(error);
        this.log(`Cue ${cue.position + 1} failed: ${message}`);
        const result = await this.dependencies.repository.recordCueFailure(prepared.id, cue.id, message);
        if (result.status === "inactive") return { status: "canceled", processed, failed };
      }

      processed += 1;
      this.options.onProgress?.({
        importId: prepared.id,
        cueId: cue.id,
        processedCues: processed,
        totalCues: prepared.totalCues,
        failed: cueFailed,
        position: cue.position,
      });

      if (this.options.paceMs > 0) await this.sleep(this.options.paceMs);
    }
  }

  /**
   * Timestamp-only YouTube path. Captions are fetched (never the video), then
   * every cue becomes a `moment` capture inside one transaction. No ffmpeg,
   * no object storage, and no per-cue loop.
   */
  private async processMomentImport(record: VideoImportRecord): Promise<ImportOutcome> {
    let prepared = record;
    if (record.totalCues === 0) {
      const controller = new AbortController();
      const stopWatching = this.watchForCancel(record.id, controller);
      try {
        const youtube = this.requireYouTube();
        const downloaded = await youtube.prepare(record, {
          signal: controller.signal,
          includeVideo: false,
        });
        const result = await this.dependencies.repository.prepare(record.id, downloaded.cues);
        if (result.status === "inactive") return { status: "canceled", processed: 0, failed: 0 };
        this.log(`Prepared ${result.totalCues} timestamp-only cues from YouTube captions.`);
      } catch (error) {
        if (error instanceof YouTubeError && error.code === "YOUTUBE_CANCELED") {
          return { status: "canceled", processed: 0, failed: 0 };
        }
        const message = describeError(error);
        await this.dependencies.repository.markFailed(record.id, message);
        return { status: "failed", processed: 0, failed: 0, message };
      } finally {
        stopWatching();
      }
      const refreshed = await this.dependencies.repository.findById(record.id);
      if (!refreshed) return { status: "failed", processed: 0, failed: 0, message: "Import disappeared." };
      prepared = refreshed;
    }

    const completed = await this.dependencies.repository.completeMomentImport(prepared.id);
    if (completed.status === "inactive") return { status: "canceled", processed: 0, failed: 0 };
    const final = await this.dependencies.repository.finalize(prepared.id);
    if (!final) return { status: "failed", processed: 0, failed: 0, message: "Import disappeared." };
    if (final.status === "failed") {
      return { status: "failed", processed: 0, failed: 0, message: final.errorMessage ?? "Import failed." };
    }
    if (final.status === "canceled") return { status: "canceled", processed: 0, failed: 0 };
    if (final.status !== "completed") {
      const message = "VIDEO_IMPORT_INCOMPLETE: Timestamp-only import did not complete.";
      await this.dependencies.repository.markFailed(final.id, message);
      return { status: "failed", processed: 0, failed: 0, message };
    }
    await this.cleanupSourceIfDone(final);
    return { status: "completed", processed: completed.createdCount, failed: 0 };
  }

  private async renderAndStore(
    record: VideoImportRecord,
    cue: { id: string; position: number; startMs: number; endMs: number; text: string },
  ): Promise<{ objectKey: string; byteSize: number; width: number; height: number }> {
    const source = record.sourceKind === "youtube_url"
      ? await this.requireYouTube().resolveVideo(record)
      : await this.dependencies.inbox.resolve(record.sourceFilename);
    const sampleMs = sampleTimeMs(cue.startMs, cue.endMs);
    let frame: Awaited<ReturnType<typeof renderVideoFrame>>;
    try {
      frame = await this.renderFrameAt(source.path, sampleMs, record, cue.text);
    } catch {
      // A failed decode at one timestamp is often just a bad seek. Move a
      // little further into the cue, but never past its end.
      const retryMs = Math.min(cue.endMs - 50, sampleMs + 150);
      if (retryMs <= sampleMs) throw new Error("Frame extraction failed at the cue start.");
      frame = await this.renderFrameAt(source.path, retryMs, record, cue.text);
    }

    const objectKey = captureObjectKey(cue.id);
    await this.dependencies.storage.put(objectKey, frame.bytes, {
      contentType: frame.mimeType,
    });
    return {
      objectKey,
      byteSize: frame.bytes.byteLength,
      width: frame.width,
      height: frame.height,
    };
  }

  private async renderFrameAt(
    path: string,
    sampleMs: number,
    record: VideoImportRecord,
    text: string,
  ): Promise<{ bytes: Uint8Array; mimeType: "image/webp"; width: number; height: number }> {
    const png = await this.extractFrame(path, sampleMs);
    return this.renderFrame(png, {
      subtitleText: record.burnSubtitle ? text : null,
      maximumDimension: frameMaximumDimension(record.videoHeight),
    });
  }

  private async buildCues(record: VideoImportRecord): Promise<NewVideoCue[]> {
    const source = await this.dependencies.inbox.resolve(record.sourceFilename);
    let probe: VideoProbe;
    try {
      probe = await this.probe(source.path);
    } catch (error) {
      throw new Error(`VIDEO_PROBE_FAILED: ${describeError(error)}`);
    }
    if (probe.isHdr) {
      throw new Error("VIDEO_HDR_UNSUPPORTED: HDR video is not supported yet.");
    }
    if (probe.width > MAX_VIDEO_WIDTH || probe.height > MAX_VIDEO_HEIGHT) {
      throw new Error(
        `VIDEO_RESOLUTION_UNSUPPORTED: ${probe.width}x${probe.height} exceeds the 1080p limit.`,
      );
    }

    const track = record.subtitleTrackIndex === null
      ? pickSubtitleTrack(probe)
      : pickSubtitleTrack(probe, record.subtitleTrackIndex);
    if (!track) {
      throw new Error("SUBTITLE_TRACK_NOT_FOUND: The selected subtitle track was not found.");
    }
    if (!track.textBased) {
      throw new Error(
        `SUBTITLE_TRACK_NOT_TEXT: Track ${track.index} is ${track.codec}; upload an SRT instead.`,
      );
    }

    const srt = await this.extractSubtitle(source.path, track.index);
    const parsed = parseSrtDocument(srt);
    if (parsed.truncated || parsed.cues.length > MAX_SUBTITLE_CUES) {
      throw new Error(`SUBTITLE_TOO_MANY_CUES: The track has more than ${MAX_SUBTITLE_CUES} cues.`);
    }
    const cues = applyCueOffset(parsed.cues, record.offsetMs)
      .map((cue) => ({ ...cue, text: normalizeSubtitleText(cue.text) }))
      .filter((cue) => cue.text.length > 0)
      .map((cue, position) => ({
        id: crypto.randomUUID(),
        position,
        startMs: cue.startMs,
        endMs: cue.endMs,
        text: cue.text,
      }));
    if (cues.length === 0) {
      throw new Error("SUBTITLE_NO_CUES: The subtitle track has no usable cues.");
    }
    return cues;
  }

  private async cleanupSourceIfDone(record: VideoImportRecord): Promise<void> {
    if (record.failedCues > 0 || this.options.keepSource) return;
    try {
      if (record.sourceKind === "youtube_url") {
        await this.requireYouTube().delete(record.id);
      } else {
        await this.dependencies.inbox.delete(record.sourceFilename);
      }
      await this.dependencies.repository.markSourceDeleted(record.id);
    } catch (error) {
      this.log(`Could not delete ${record.sourceFilename}: ${describeError(error)}`);
    }
  }

  /**
   * A cancel can land while yt-dlp is still preparing the import. The API
   * deletes the work folder and marks the source deleted, but the download
   * running in this worker can recreate the folder afterwards. Stale-source
   * cleanup skips rows that are already marked deleted, so remove the folder
   * here or it outlives the import.
   */
  private async discardCanceledYouTubeSource(record: VideoImportRecord): Promise<void> {
    if (record.sourceKind !== "youtube_url") return;
    try {
      const current = await this.dependencies.repository.findById(record.id);
      if (current && current.status !== "canceled") return;
      await this.requireYouTube().delete(record.id);
      await this.dependencies.repository.markSourceDeleted(record.id);
    } catch (error) {
      this.log(`Could not delete YouTube work folder for ${record.id}: ${describeError(error)}`);
    }
  }

  /**
   * Polls the import while a download runs and aborts when the row is gone or
   * no longer active. The API cannot reach into this process to stop yt-dlp,
   * so the worker has to notice the cancel itself.
   */
  private watchForCancel(importId: string, controller: AbortController): () => void {
    const intervalMs = Math.max(250, this.options.cancelPollMs ?? DEFAULT_CANCEL_POLL_MS);
    let stopped = false;
    let checking = false;
    const timer = setInterval(() => {
      if (checking) return;
      checking = true;
      void this.dependencies.repository
        .findById(importId)
        .then((current) => {
          if (stopped) return;
          if (!current || !ACTIVE_IMPORT_STATUSES.has(current.status)) controller.abort();
        })
        .catch(() => {
          // A failed poll must not abort a healthy download; the next tick retries.
        })
        .finally(() => {
          checking = false;
        });
    }, intervalMs);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }

  private requireYouTube(): YouTubeSource {
    if (!this.dependencies.youtube) {
      throw new YouTubeError(
        "YOUTUBE_NOT_CONFIGURED",
        "YouTube imports are not configured on this worker.",
      );
    }
    return this.dependencies.youtube;
  }

  private async deleteObjectQuietly(objectKey: string): Promise<void> {
    try {
      const deleted = await deleteMediaObjectOrQueue(objectKey, {
        storage: this.dependencies.storage,
        deletionJobs: this.dependencies.deletionJobs,
      });
      if (!deleted) this.log(`Could not delete ${objectKey}; queued it for media cleanup.`);
    } catch (error) {
      // The cancel path must stay quiet even when queueing the retry fails.
      this.log(`Could not delete or queue ${objectKey}: ${describeError(error)}`);
    }
  }

  private log(message: string): void {
    this.options.onLog?.(message);
  }
}

function frameFilename(sourceFilename: string, position: number): string {
  const base = sourceFilename.replace(/\.[^.]+$/, "");
  return `${base}-${(position + 1).toString().padStart(4, "0")}.webp`;
}

function describeError(error: unknown): string {
  if (error instanceof VideoInboxError) return `${error.code}: ${error.message}`;
  if (error instanceof YouTubeError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message.slice(0, 4_000);
  return String(error).slice(0, 4_000);
}

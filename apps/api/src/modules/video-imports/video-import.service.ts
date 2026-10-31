import { AppError } from "../../http/errors";
import type { CaptureSessionRepository } from "../capture-sessions/capture-session.repository";
import type { CaptureService } from "../captures/capture.service";
import {
  decodeSubtitleFile,
  MAX_SUBTITLE_CUES,
  MAX_SUBTITLE_FILE_BYTES,
  parseSrtDocument,
} from "../subtitle-imports/subtitle-parser";
import { VideoInboxError, type VideoInbox, type VideoSourceStore } from "./video-file-inbox";
import {
  pickSubtitleTrack,
  probeVideo,
  type VideoProbe,
} from "./video-frame-extractor";
import {
  applyCueOffset,
  normalizeSubtitleText,
} from "./video-subtitle";
import type {
  NewVideoCue,
  VideoImportRepository,
  VideoImportStatus,
  VideoImportView,
  VideoSubtitleSource,
} from "./video-import.repository";

const ACTIVE_STATUSES: ReadonlySet<VideoImportStatus> = new Set(["queued", "preparing", "processing"]);
const MAX_VIDEO_WIDTH = 1_920;
const MAX_VIDEO_HEIGHT = 1_080;

export type VideoFileView = {
  filename: string;
  sizeBytes: number;
  modifiedAt: Date;
  inUse: boolean;
};

export type CreateVideoImportInput = {
  filename: string;
  captureSessionId?: string | null;
  sourceTitle?: string | null;
  subtitleSource: VideoSubtitleSource;
  trackIndex?: number | null;
  offsetMs?: number;
  burnSubtitle?: boolean;
  srt?: {
    bytes: Uint8Array;
    originalFilename: string | null;
  } | null;
};

export type CancelVideoImportInput = {
  removeFrames?: boolean | undefined;
};

type VideoImportServiceDependencies = {
  repository: VideoImportRepository;
  sessions: Pick<CaptureSessionRepository, "findById">;
  inbox: VideoInbox | VideoSourceStore;
  captures: Pick<CaptureService, "deleteMany">;
  probe?: typeof probeVideo;
};

export class VideoImportService {
  private readonly probe: typeof probeVideo;

  constructor(private readonly dependencies: VideoImportServiceDependencies) {
    this.probe = dependencies.probe ?? probeVideo;
  }

  async listFiles(): Promise<VideoFileView[]> {
    if (!("list" in this.dependencies.inbox)) return [];
    const [files, active] = await Promise.all([
      this.dependencies.inbox.list(),
      this.dependencies.repository.listActive(),
    ]);
    const inUse = new Set(active.map((record) => record.sourceFilename));
    return files.map((file) => ({
      filename: file.filename,
      sizeBytes: file.sizeBytes,
      modifiedAt: file.modifiedAt,
      inUse: inUse.has(file.filename),
    }));
  }

  async inspect(filename: string): Promise<{ filename: string } & VideoProbe> {
    const source = await this.resolveSource(filename);
    const probe = await this.probeSource(source.path);
    return { filename: source.filename, ...probe };
  }

  async create(input: CreateVideoImportInput): Promise<VideoImportView> {
    const source = await this.resolveSource(input.filename);
    const active = await this.dependencies.repository.listActive();
    if (active.some((record) => record.sourceFilename === source.filename)) {
      throw new AppError(
        "VIDEO_IMPORT_ACTIVE",
        "This video already has an import in progress.",
        409,
      );
    }

    const captureSessionId = input.captureSessionId?.trim() || null;
    if (captureSessionId && !(await this.dependencies.sessions.findById(captureSessionId))) {
      throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    }

    const offsetMs = input.offsetMs ?? 0;
    const burnSubtitle = input.burnSubtitle ?? true;
    const sourceTitle = input.sourceTitle?.trim() || null;
    let cues: NewVideoCue[] | undefined;
    let subtitleTrackIndex: number | null = null;
    let subtitleLanguage: string | null = null;
    let subtitleFilename: string | null = null;

    if (input.subtitleSource === "upload") {
      if (!input.srt) {
        throw new AppError("SUBTITLE_FILE_REQUIRED", "An SRT file is required for this import.", 400);
      }
      cues = this.parseUploadCues(input.srt.bytes, offsetMs);
      subtitleFilename = srtFilename(input.srt.originalFilename);
    } else {
      const probe = await this.probeSource(source.path);
      ensureSupportedVideo(probe);
      const track = input.trackIndex === null || input.trackIndex === undefined
        ? pickSubtitleTrack(probe)
        : pickSubtitleTrack(probe, input.trackIndex);
      if (!track) {
        throw new AppError(
          "SUBTITLE_TRACK_NOT_FOUND",
          "The selected subtitle track was not found.",
          400,
        );
      }
      if (!track.textBased) {
        throw new AppError(
          "SUBTITLE_TRACK_NOT_TEXT",
          `Track ${track.index} is ${track.codec}; upload an SRT instead.`,
          400,
        );
      }
      subtitleTrackIndex = track.index;
      subtitleLanguage = track.language;
    }

    const importId = crypto.randomUUID();
    try {
      await this.dependencies.repository.create({
        id: importId,
        captureSessionId,
        sourceFilename: source.filename,
        sourceSizeBytes: source.sizeBytes,
        sourceTitle,
        subtitleSource: input.subtitleSource,
        subtitleTrackIndex,
        subtitleLanguage,
        subtitleFilename,
        offsetMs,
        burnSubtitle,
        ...(cues ? { cues } : {}),
      });
    } catch (error) {
      if (isActiveSourceConflict(error)) {
        throw new AppError(
          "VIDEO_IMPORT_ACTIVE",
          "This video already has an import in progress.",
          409,
        );
      }
      throw error;
    }

    const created = await this.dependencies.repository.findById(importId);
    if (!created) throw new Error("Video import could not be read after creation.");
    return created;
  }

  list(input?: { captureSessionId?: string }): Promise<VideoImportView[]> {
    return this.dependencies.repository.listRecent(input);
  }

  async get(id: string): Promise<VideoImportView> {
    const record = await this.dependencies.repository.findById(id);
    if (!record) throw new AppError("VIDEO_IMPORT_NOT_FOUND", "Video import was not found.", 404);
    return record;
  }

  async cancel(id: string, input: CancelVideoImportInput = {}): Promise<VideoImportView> {
    const record = await this.get(id);
    if (!ACTIVE_STATUSES.has(record.status)) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }

    const canceled = await this.dependencies.repository.cancel(id);
    if (!canceled) throw new AppError("VIDEO_IMPORT_NOT_FOUND", "Video import was not found.", 404);
    if (input.removeFrames) {
      // Cancel first so the worker cannot add another frame while the delete
      // runs. Any frame committed before the cancel is still picked up here.
      const captureIds = await this.dependencies.repository.listCaptureIds(id);
      if (captureIds.length > 0) await this.dependencies.captures.deleteMany(captureIds);
    }
    return canceled;
  }

  async retry(id: string): Promise<VideoImportView> {
    const record = await this.get(id);
    if (record.status !== "completed" && record.status !== "failed") {
      throw new AppError("VIDEO_IMPORT_ACTIVE", "This video import is still running.", 409);
    }
    if (record.failedCues === 0) {
      throw new AppError("VIDEO_IMPORT_NO_FAILED_CUES", "There are no failed cues to retry.", 409);
    }

    const active = await this.dependencies.repository.listActive();
    if (active.some((item) => item.id !== id && item.sourceFilename === record.sourceFilename)) {
      throw new AppError(
        "VIDEO_IMPORT_ACTIVE",
        "This video already has an import in progress.",
        409,
      );
    }

    try {
      await this.dependencies.inbox.resolve(record.sourceFilename);
    } catch (error) {
      if (error instanceof VideoInboxError) {
        throw new AppError(
          "VIDEO_SOURCE_MISSING",
          "The video is no longer in the inbox, so failed cues cannot be retried.",
          409,
        );
      }
      throw error;
    }

    const retried = await this.dependencies.repository.resetFailedCues(id);
    if (!retried) {
      throw new AppError("VIDEO_IMPORT_NOT_RETRYABLE", "This video import cannot be retried.", 409);
    }
    return retried;
  }

  async requestRun(id: string): Promise<VideoImportView> {
    const record = await this.get(id);
    if (!ACTIVE_STATUSES.has(record.status)) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }

    // A processing import is already owned by a worker, so the request is a
    // no-op. A queued one needs its source before the on-demand cron can start.
    if (record.status !== "processing") {
      try {
        await this.dependencies.inbox.resolve(record.sourceFilename);
      } catch (error) {
        if (error instanceof VideoInboxError) {
          throw new AppError(
            "VIDEO_SOURCE_MISSING",
            "The video is no longer in the inbox, so this import cannot start.",
            409,
          );
        }
        throw error;
      }
    }

    const requested = await this.dependencies.repository.requestRun(id);
    if (!requested) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    return requested;
  }

  private parseUploadCues(bytes: Uint8Array, offsetMs: number): NewVideoCue[] {
    if (bytes.byteLength === 0) {
      throw new AppError("EMPTY_SUBTITLE_FILE", "The uploaded subtitle file is empty.", 400);
    }
    if (bytes.byteLength > MAX_SUBTITLE_FILE_BYTES) {
      throw new AppError("SUBTITLE_FILE_TOO_LARGE", "The subtitle file exceeds the size limit.", 413);
    }

    let content: string;
    try {
      content = decodeSubtitleFile(bytes);
    } catch {
      throw new AppError("INVALID_SUBTITLE_ENCODING", "The subtitle file must be UTF-8 text.", 400);
    }

    const parsed = parseSrtDocument(content);
    if (parsed.truncated || parsed.cues.length > MAX_SUBTITLE_CUES) {
      throw new AppError(
        "SUBTITLE_TOO_MANY_CUES",
        `The subtitle file has more than ${MAX_SUBTITLE_CUES.toLocaleString("en-US")} cues.`,
        400,
      );
    }
    if (parsed.cues.length === 0) {
      throw new AppError("SUBTITLE_NO_CUES", "No subtitle cues with text were found.", 400);
    }

    const cues = applyCueOffset(
      parsed.cues.map((cue) => ({ ...cue, text: normalizeSubtitleText(cue.text) })),
      offsetMs,
    )
      .filter((cue) => cue.text.length > 0)
      .map((cue) => ({
        id: crypto.randomUUID(),
        position: cue.position,
        startMs: cue.startMs,
        endMs: cue.endMs,
        text: cue.text,
      }));
    if (cues.length === 0) {
      throw new AppError("SUBTITLE_NO_CUES", "No subtitle cues with text were found.", 400);
    }
    return cues;
  }

  private async resolveSource(filename: string) {
    try {
      return await this.dependencies.inbox.resolve(filename);
    } catch (error) {
      if (!(error instanceof VideoInboxError)) throw error;
      const status = error.code === "VIDEO_TOO_LARGE"
        ? 413
        : error.code === "VIDEO_NOT_FOUND"
          ? 404
          : 400;
      throw new AppError(error.code, error.message, status);
    }
  }

  private async probeSource(path: string): Promise<VideoProbe> {
    try {
      return await this.probe(path);
    } catch (error) {
      throw new AppError(
        "VIDEO_PROBE_FAILED",
        error instanceof Error ? error.message : "The video could not be read.",
        400,
      );
    }
  }
}

function ensureSupportedVideo(probe: VideoProbe): void {
  if (probe.isHdr) {
    throw new AppError("VIDEO_HDR_UNSUPPORTED", "HDR video is not supported yet.", 400);
  }
  if (probe.width > MAX_VIDEO_WIDTH || probe.height > MAX_VIDEO_HEIGHT) {
    throw new AppError(
      "VIDEO_RESOLUTION_UNSUPPORTED",
      `${probe.width}x${probe.height} exceeds the 1080p limit.`,
      400,
    );
  }
}

function srtFilename(value: string | null): string {
  const basename = value?.split(/[\\/]/).pop()?.trim();
  return (basename || "subtitles.srt").slice(0, 500);
}

function isActiveSourceConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : String(error);
  return code === "23505" || message.includes("video_imports_active_source_unique");
}

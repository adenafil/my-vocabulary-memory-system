import { AppError } from "../../http/errors";
import { detectImageMimeType } from "../../infrastructure/image/image-signature";
import { captureObjectKey } from "../../infrastructure/storage/storage-keys";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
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
  isForcedSubtitleTrack,
  pickSubtitleTrack,
  probeVideo,
  type VideoProbe,
} from "./video-frame-extractor";
import { renderVideoFrame } from "./video-frame-renderer";
import {
  applyCueOffset,
  normalizeSubtitleText,
  sampleTimeMs,
} from "./video-subtitle";
import type {
  NewVideoCue,
  VideoCueStatus,
  VideoImportRepository,
  VideoImportStatus,
  VideoImportView,
  VideoSubtitleOrigin,
  VideoSubtitleSource,
} from "./video-import.repository";
import { YouTubeError, type YouTubeInspection, type YouTubeSource } from "./youtube-client";
import { pickEnglishCaptionTrack } from "./youtube-captions";
import {
  YouTubeCookieError,
  type YouTubeCookieStatus,
  type YouTubeCookieStore,
} from "./youtube-cookie-store";
import { YouTubeUrlError } from "./youtube-url";

const ACTIVE_STATUSES: ReadonlySet<VideoImportStatus> = new Set(["queued", "preparing", "processing"]);
const MAX_VIDEO_WIDTH = 1_920;
const MAX_VIDEO_HEIGHT = 1_080;
export const MAX_REMOTE_FRAME_BYTES = 8 * 1024 * 1024;
const REMOTE_FRAME_MAX_DIMENSION = 1_280;
const REMOTE_FRAME_QUALITY = 80;

export type VideoFileView = {
  filename: string;
  sizeBytes: number;
  modifiedAt: Date;
  inUse: boolean;
};

export type CreateVideoImportInput = {
  filename: string;
  userId?: string | null;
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

export type InspectYouTubeInput = {
  url: string;
  language?: string | null;
  origin?: VideoSubtitleOrigin | null;
};

export type CreateYouTubeImportInput = InspectYouTubeInput & {
  userId?: string | null;
  captureSessionId?: string | null;
  createSession?: boolean;
  captureFrames?: boolean;
  /** 480 or 720; defaults to 480 when omitted. */
  videoHeight?: number | null;
};

export type CreateRemoteVideoImportInput = {
  userId: string;
  clientRequestId: string;
  filename: string;
  sourceSizeBytes: number;
  sourceTitle?: string | null;
  captureSessionId?: string | null;
  deviceName: string;
  offsetMs?: number;
  burnSubtitle?: boolean;
  subtitleTrackIndex?: number | null;
  subtitleLanguage?: string | null;
  subtitleFilename?: string | null;
  srt: Uint8Array;
};

export type RemoteCueView = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  sampleTimeMs: number;
  text: string;
  status: VideoCueStatus;
  errorMessage: string | null;
};

export type RemoteCueQuery = {
  status: "pending" | "failed" | "all";
  afterPosition: number;
  limit: number;
};

export type RemoteFrameInput = {
  userId: string;
  importId: string;
  cueId: string;
  bytes: Uint8Array;
};

export type RemoteFrameResult = {
  status: "recorded" | "duplicate";
  import: VideoImportView;
};

export type CancelVideoImportInput = {
  removeFrames?: boolean | undefined;
};

type VideoImportServiceDependencies = {
  repository: VideoImportRepository;
  sessions: Pick<CaptureSessionRepository, "findById"> & Partial<Pick<CaptureSessionRepository, "create" | "delete">>;
  inbox: VideoInbox | VideoSourceStore;
  captures: Pick<CaptureService, "deleteMany">;
  storage?: Pick<ObjectStorage, "put" | "delete">;
  probe?: typeof probeVideo;
  renderFrame?: typeof renderVideoFrame;
  youtube?: YouTubeSource;
  youtubeCookies?: YouTubeCookieStore;
};

export class VideoImportService {
  private readonly probe: typeof probeVideo;
  private readonly renderFrame: typeof renderVideoFrame;

  constructor(private readonly dependencies: VideoImportServiceDependencies) {
    this.probe = dependencies.probe ?? probeVideo;
    this.renderFrame = dependencies.renderFrame ?? renderVideoFrame;
  }

  async listFiles(): Promise<VideoFileView[]> {
    if (!("list" in this.dependencies.inbox)) return [];
    const [files, active] = await Promise.all([
      this.dependencies.inbox.list(),
      this.dependencies.repository.listActive(),
    ]);
    const inUse = new Set(
      active.filter((record) => record.sourceKind === "server_inbox").map((record) => record.sourceFilename),
    );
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
    if (active.some((record) =>
      record.sourceKind === "server_inbox" && record.sourceFilename === source.filename
    )) {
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
        const forcedOnly = (input.trackIndex === null || input.trackIndex === undefined)
          && probe.subtitleTracks.some(
            (candidate) => candidate.textBased && isForcedSubtitleTrack(candidate),
          );
        throw new AppError(
          forcedOnly ? "SUBTITLE_TRACK_FORCED_ONLY" : "SUBTITLE_TRACK_NOT_FOUND",
          forcedOnly
            ? "Only forced or partial subtitle tracks were found. Upload a full SRT instead."
            : "The selected subtitle track was not found.",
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
        userId: input.userId ?? null,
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

  list(input?: { captureSessionId?: string; userId?: string }): Promise<VideoImportView[]> {
    return this.dependencies.repository.listRecent(input);
  }

  async inspectYouTube(input: InspectYouTubeInput): Promise<YouTubeInspection> {
    const youtube = this.requireYouTube();
    try {
      return await youtube.inspect(input.url, {
        language: input.language ?? null,
        origin: input.origin ?? null,
      });
    } catch (error) {
      throw mapYouTubeError(error);
    }
  }

  async youtubeCookieStatus(): Promise<YouTubeCookieStatus> {
    const store = this.requireYouTubeCookies();
    try {
      return await store.status();
    } catch (error) {
      throw mapYouTubeCookieError(error);
    }
  }

  /**
   * Replaces the shared yt-dlp cookie jar. The API keeps only status metadata;
   * cookie values are never sent back to the browser or written to a log.
   */
  async uploadYouTubeCookies(bytes: Uint8Array): Promise<YouTubeCookieStatus> {
    const store = this.requireYouTubeCookies();
    try {
      return await store.save(bytes);
    } catch (error) {
      throw mapYouTubeCookieError(error);
    }
  }

  async clearYouTubeCookies(): Promise<YouTubeCookieStatus> {
    const store = this.requireYouTubeCookies();
    try {
      return await store.clear();
    } catch (error) {
      throw mapYouTubeCookieError(error);
    }
  }

  /**
   * Queues a YouTube import. It deliberately does not download the film here:
   * the scheduled worker owns that long-running work and deletes it afterwards.
   */
  async createYouTube(input: CreateYouTubeImportInput): Promise<VideoImportView> {
    const youtube = this.requireYouTube();
    let lookup;
    try {
      lookup = await youtube.lookup(input.url);
    } catch (error) {
      throw mapYouTubeError(error);
    }

    const videoHeight = input.videoHeight ?? 480;
    if (videoHeight !== 480 && videoHeight !== 720) {
      throw new AppError("YOUTUBE_HEIGHT_UNSUPPORTED", "Choose 480p or 720p.", 400);
    }
    if (videoHeight > lookup.maxHeight) {
      throw new AppError(
        "YOUTUBE_HEIGHT_UNSUPPORTED",
        `This server allows at most ${lookup.maxHeight}p downloads.`,
        400,
      );
    }

    const track = pickEnglishCaptionTrack(lookup.tracks, {
      language: input.language ?? null,
      origin: input.origin ?? null,
    });
    if (!track) {
      throw new AppError(
        "YOUTUBE_SUBTITLES_UNAVAILABLE",
        input.origin === "auto"
          ? "This video has no original English auto-generated captions."
          : "This video has no English captions.",
        400,
      );
    }

    const requestedSessionId = input.captureSessionId?.trim() || null;
    if (requestedSessionId && !(await this.dependencies.sessions.findById(requestedSessionId))) {
      throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    }

    const active = await this.dependencies.repository.listActive();
    if (active.some((record) =>
      record.sourceKind === "youtube_url" && record.sourceVideoId === lookup.video.videoId
    )) {
      throw new AppError(
        "VIDEO_IMPORT_ACTIVE",
        "This YouTube video already has an import in progress.",
        409,
      );
    }

    let captureSessionId = requestedSessionId;
    let createdSessionId: string | null = null;
    if (!captureSessionId && input.createSession) {
      const create = this.dependencies.sessions.create;
      if (!create) {
        throw new AppError(
          "CAPTURE_SESSION_UNAVAILABLE",
          "Session creation is not available on this server.",
          503,
        );
      }
      const session = await create.call(this.dependencies.sessions, {
        id: crypto.randomUUID(),
        name: lookup.video.title,
        sourceType: "YouTube",
        sourceTitle: lookup.video.title,
        sourceDetail: lookup.video.channel,
        sourceUrl: lookup.video.url,
        encounteredAt: lookup.video.publishedAt ? new Date(lookup.video.publishedAt) : null,
      });
      createdSessionId = session.id;
      captureSessionId = session.id;
    }

    const importId = crypto.randomUUID();
    try {
      await this.dependencies.repository.create({
        id: importId,
        captureSessionId,
        userId: input.userId ?? null,
        sourceKind: "youtube_url",
        sourceFilename: `${lookup.video.videoId}.mp4`,
        sourceSizeBytes: 0,
        sourceTitle: lookup.video.title,
        sourceUrl: lookup.video.url,
        sourceVideoId: lookup.video.videoId,
        sourceChannel: lookup.video.channel,
        sourceDurationMs: lookup.video.durationMs,
        playableInEmbed: lookup.video.playableInEmbed,
        videoHeight,
        subtitleSource: "youtube",
        subtitleTrackIndex: null,
        subtitleLanguage: track.language,
        subtitleFilename: null,
        subtitleOrigin: track.origin,
        subtitleTranslated: false,
        offsetMs: 0,
        burnSubtitle: true,
        captureFrames: input.captureFrames ?? true,
      });
    } catch (error) {
      if (createdSessionId) await this.discardCreatedSession(createdSessionId, importId);
      if (isUniqueViolationOn(error, "video_imports_active_youtube_unique")) {
        throw new AppError(
          "VIDEO_IMPORT_ACTIVE",
          "This YouTube video already has an import in progress.",
          409,
        );
      }
      throw error;
    }

    const created = await this.dependencies.repository.findById(importId);
    if (!created) throw new Error("Video import could not be read after creation.");
    return created;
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
    if (canceled.sourceKind === "youtube_url") {
      await this.deleteYouTubeSource(id);
    }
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

    // YouTube can fail before a single cue exists (captions, download, probe),
    // so its retry does not require failed cues or a source on disk.
    if (record.sourceKind === "youtube_url") {
      const retried = await this.dependencies.repository.retryYouTube(id);
      if (!retried) {
        throw new AppError("VIDEO_IMPORT_NOT_RETRYABLE", "This video import cannot be retried.", 409);
      }
      return retried;
    }

    if (record.failedCues === 0) {
      throw new AppError("VIDEO_IMPORT_NO_FAILED_CUES", "There are no failed cues to retry.", 409);
    }

    // A remote import has no inbox source; the phone will pick the retried
    // cues up from its next listing. The owner check happens on the remote
    // route before this runs.
    if (record.sourceKind === "device_remote") {
      const active = await this.dependencies.repository.listActive(
        record.userId ? { userId: record.userId } : undefined,
      );
      if (active.some((item) =>
        item.id !== id
        && item.sourceKind === "device_remote"
        && item.sourceFilename === record.sourceFilename
        && item.deviceName === record.deviceName
      )) {
        throw new AppError(
          "VIDEO_IMPORT_ACTIVE",
          "This video already has an import in progress.",
          409,
        );
      }
      return this.resetFailedCues(id, "remote");
    }

    const active = await this.dependencies.repository.listActive();
    if (active.some((item) =>
      item.id !== id
      && item.sourceKind === "server_inbox"
      && item.sourceFilename === record.sourceFilename
    )) {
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

    return this.resetFailedCues(id, "server");
  }

  /**
   * Resetting the cues makes the import active again, so the unique index can
   * still reject a retry that raced with another import of the same film.
   */
  private async resetFailedCues(
    id: string,
    mode: "server" | "remote",
  ): Promise<VideoImportView> {
    try {
      const retried = await this.dependencies.repository.resetFailedCues(id, mode);
      if (!retried) {
        throw new AppError("VIDEO_IMPORT_NOT_RETRYABLE", "This video import cannot be retried.", 409);
      }
      return retried;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isActiveSourceConflict(error)) {
        throw new AppError(
          "VIDEO_IMPORT_ACTIVE",
          "This video already has an import in progress.",
          409,
        );
      }
      throw error;
    }
  }

  /**
   * Creates an import whose video never leaves the phone. The client sends the
   * subtitle file up front, so the server can hand out cue timestamps and burn
   * the same overlay it would for an inbox import.
   */
  async createRemote(input: CreateRemoteVideoImportInput): Promise<VideoImportView> {
    const clientRequestId = input.clientRequestId.trim();
    const deviceName = input.deviceName.trim();
    const filename = safeFilename(input.filename);
    if (!clientRequestId || !deviceName) {
      throw new AppError(
        "VIDEO_REMOTE_METADATA_REQUIRED",
        "clientRequestId and deviceName are required.",
        400,
      );
    }
    if (!filename) {
      throw new AppError("VIDEO_FILENAME_INVALID", "A video filename is required.", 400);
    }

    // The phone retries a create when the response was lost; the idempotency
    // key makes that safe.
    const existing = await this.dependencies.repository.findByClientRequestId(
      input.userId,
      clientRequestId,
    );
    if (existing) return existing;

    const captureSessionId = input.captureSessionId?.trim() || null;
    if (captureSessionId && !(await this.dependencies.sessions.findById(captureSessionId))) {
      throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    }

    const active = await this.dependencies.repository.listActive({ userId: input.userId });
    if (active.some((record) =>
      record.sourceKind === "device_remote"
      && record.sourceFilename === filename
      && record.deviceName === deviceName
    )) {
      throw new AppError(
        "VIDEO_IMPORT_ACTIVE",
        "This video already has an import in progress on this device.",
        409,
      );
    }

    const offsetMs = input.offsetMs ?? 0;
    const cues = this.parseUploadCues(input.srt, offsetMs);
    const subtitleTrackIndex = input.subtitleTrackIndex ?? null;
    const subtitleLanguage = input.subtitleLanguage?.trim() || null;
    const importId = crypto.randomUUID();
    try {
      await this.dependencies.repository.create({
        id: importId,
        captureSessionId,
        userId: input.userId,
        sourceKind: "device_remote",
        deviceName,
        clientRequestId,
        sourceFilename: filename,
        sourceSizeBytes: input.sourceSizeBytes,
        sourceTitle: input.sourceTitle?.trim() || null,
        subtitleSource: subtitleTrackIndex === null ? "upload" : "embedded",
        subtitleTrackIndex,
        subtitleLanguage,
        subtitleFilename: srtFilename(input.subtitleFilename ?? null),
        offsetMs,
        burnSubtitle: input.burnSubtitle ?? true,
        cues,
      });
    } catch (error) {
      if (isUniqueViolationOn(error, "video_imports_client_request_unique")) {
        const duplicate = await this.dependencies.repository.findByClientRequestId(
          input.userId,
          clientRequestId,
        );
        if (duplicate) return duplicate;
      }
      if (isUniqueViolationOn(error, "video_imports_active_remote_unique")) {
        throw new AppError(
          "VIDEO_IMPORT_ACTIVE",
          "This video already has an import in progress on this device.",
          409,
        );
      }
      throw error;
    }

    const created = await this.dependencies.repository.findById(importId);
    if (!created) throw new Error("Video import could not be read after creation.");
    return created;
  }

  async getRemote(userId: string, id: string): Promise<VideoImportView> {
    return this.assertRemoteOwner(userId, id);
  }

  async startRemote(userId: string, id: string): Promise<VideoImportView> {
    const record = await this.assertRemoteOwner(userId, id);
    if (record.status === "processing") {
      await this.dependencies.repository.touchActivity(id);
      return record;
    }
    if (record.status !== "queued" && record.status !== "preparing") {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    const started = await this.dependencies.repository.markProcessing(id);
    if (!started) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    return started;
  }

  async listRemoteCues(
    userId: string,
    id: string,
    query: RemoteCueQuery,
  ): Promise<{ cues: RemoteCueView[]; nextPosition: number | null }> {
    await this.assertRemoteOwner(userId, id);
    const page = await this.dependencies.repository.listCues({
      importId: id,
      status: query.status,
      afterPosition: query.afterPosition,
      limit: query.limit,
    });
    return {
      cues: page.cues.map((cue) => ({
        id: cue.id,
        position: cue.position,
        startMs: cue.startMs,
        endMs: cue.endMs,
        sampleTimeMs: sampleTimeMs(cue.startMs, cue.endMs),
        text: cue.text,
        status: cue.status,
        errorMessage: cue.errorMessage,
      })),
      nextPosition: page.nextPosition,
    };
  }

  /**
   * Stores one frame the phone extracted. The server burns the subtitle so the
   * output is byte-for-byte the same style as an inbox import.
   */
  async recordRemoteFrame(input: RemoteFrameInput): Promise<RemoteFrameResult> {
    const record = await this.assertRemoteOwner(input.userId, input.importId);
    if (input.bytes.byteLength === 0) {
      throw new AppError("VIDEO_FRAME_EMPTY", "The frame is empty.", 400);
    }
    if (input.bytes.byteLength > MAX_REMOTE_FRAME_BYTES) {
      throw new AppError("VIDEO_FRAME_TOO_LARGE", "The frame exceeds the 8 MB limit.", 413);
    }
    if (detectImageMimeType(input.bytes) !== "image/webp") {
      throw new AppError("VIDEO_FRAME_TYPE_UNSUPPORTED", "Frames must be WebP images.", 400);
    }

    const cue = await this.dependencies.repository.findCue(record.id, input.cueId);
    if (!cue) {
      throw new AppError("VIDEO_CUE_NOT_FOUND", "Video cue was not found.", 404);
    }

    // Re-uploading a finished cue must not overwrite the capture that already
    // points at this object key. This check comes before the status check so a
    // lost response for the final frame retries as a duplicate instead of a
    // spurious "not active" error after the import auto-completed.
    if (await this.dependencies.repository.captureExists(cue.id)) {
      return { status: "duplicate", import: record };
    }

    if (record.status !== "processing") {
      throw new AppError(
        "VIDEO_IMPORT_NOT_ACTIVE",
        "Start the import before uploading frames.",
        409,
      );
    }

    const storage = this.requireStorage();
    let rendered: Awaited<ReturnType<typeof renderVideoFrame>>;
    try {
      rendered = await this.renderFrame(input.bytes, {
        subtitleText: record.burnSubtitle ? cue.text : null,
        maximumDimension: REMOTE_FRAME_MAX_DIMENSION,
        quality: REMOTE_FRAME_QUALITY,
      });
    } catch {
      throw new AppError("VIDEO_FRAME_INVALID", "The frame could not be decoded.", 400);
    }

    const objectKey = captureObjectKey(cue.id);
    await storage.put(objectKey, rendered.bytes, {
      contentType: rendered.mimeType,
      contentLength: rendered.bytes.byteLength,
    });

    const result = await this.dependencies.repository.recordCapture({
      importId: record.id,
      cueId: cue.id,
      objectKey,
      originalFilename: frameFilename(record.sourceFilename, cue.position),
      byteSize: rendered.bytes.byteLength,
      width: rendered.width,
      height: rendered.height,
    });
    if (result.status === "inactive") {
      await this.deleteFrameQuietly(storage, objectKey);
      throw new AppError(
        "VIDEO_IMPORT_NOT_ACTIVE",
        "This video import is no longer running.",
        409,
      );
    }

    await this.dependencies.repository.touchActivity(record.id);
    const updated = await this.dependencies.repository.findById(record.id);
    return {
      status: result.status === "duplicate" ? "duplicate" : "recorded",
      import: updated ?? record,
    };
  }

  async failRemoteCue(
    userId: string,
    id: string,
    cueId: string,
    message: string,
  ): Promise<VideoImportView> {
    const record = await this.assertRemoteOwner(userId, id);
    if (record.status !== "processing") {
      if (record.status === "completed" || record.status === "canceled" || record.status === "failed") {
        return record;
      }
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    if (!(await this.dependencies.repository.findCue(id, cueId))) {
      throw new AppError("VIDEO_CUE_NOT_FOUND", "Video cue was not found.", 404);
    }

    const result = await this.dependencies.repository.recordCueFailure(id, cueId, message);
    if (result.status === "inactive") {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    await this.dependencies.repository.touchActivity(id);
    return (await this.dependencies.repository.findById(id)) ?? record;
  }

  /**
   * Idempotent settle call. Cues normally complete the import as they finish;
   * this covers a phone that ran out of work between two status polls.
   */
  async completeRemote(userId: string, id: string): Promise<VideoImportView> {
    const record = await this.assertRemoteOwner(userId, id);
    if (!ACTIVE_STATUSES.has(record.status)) return record;
    await this.dependencies.repository.finalize(id);
    return (await this.dependencies.repository.findById(id)) ?? record;
  }

  async cancelRemote(
    userId: string,
    id: string,
    input: CancelVideoImportInput = {},
  ): Promise<VideoImportView> {
    const record = await this.assertRemoteOwner(userId, id);
    if (record.status === "canceled") return record;
    if (!ACTIVE_STATUSES.has(record.status)) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }
    return this.cancel(id, input);
  }

  async retryRemote(userId: string, id: string): Promise<VideoImportView> {
    await this.assertRemoteOwner(userId, id);
    return this.retry(id);
  }

  private async assertRemoteOwner(userId: string, id: string): Promise<VideoImportView> {
    const record = await this.dependencies.repository.findById(id);
    if (!record || record.sourceKind !== "device_remote" || record.userId !== userId) {
      throw new AppError("VIDEO_IMPORT_NOT_FOUND", "Video import was not found.", 404);
    }
    return record;
  }

  private requireYouTube(): YouTubeSource {
    if (!this.dependencies.youtube) {
      throw new AppError(
        "YOUTUBE_NOT_CONFIGURED",
        "YouTube imports are not configured on this server.",
        503,
      );
    }
    return this.dependencies.youtube;
  }

  private requireYouTubeCookies(): YouTubeCookieStore {
    if (!this.dependencies.youtubeCookies) {
      throw new AppError(
        "YOUTUBE_COOKIES_NOT_CONFIGURED",
        "YouTube cookies are not configured on this server.",
        503,
      );
    }
    return this.dependencies.youtubeCookies;
  }

  private async deleteYouTubeSource(id: string): Promise<void> {
    const youtube = this.dependencies.youtube;
    if (!youtube) return;
    try {
      await youtube.delete(id);
      await this.dependencies.repository.markSourceDeleted(id);
    } catch {
      // The cancel succeeded; a leftover work folder is removed by the
      // scheduled source cleanup after it ages out.
    }
  }

  /**
   * The Session is inserted before the import row so the import can reference
   * it. If the insert loses the active-YouTube race or otherwise fails, remove
   * the empty Session instead of leaving it behind. The import write is
   * transactional, so a failed insert leaves no row; if a row is still there,
   * the commit succeeded and its Session must stay. Cleanup is best effort:
   * the original failure is what the caller needs to see.
   */
  private async discardCreatedSession(sessionId: string, importId: string): Promise<void> {
    try {
      if (await this.dependencies.repository.findById(importId)) return;
      await this.dependencies.sessions.delete?.(sessionId, "detach");
    } catch {
      // A stray empty Session is less important than the original error.
    }
  }

  private requireStorage(): Pick<ObjectStorage, "put" | "delete"> {
    if (!this.dependencies.storage) {
      throw new AppError(
        "VIDEO_STORAGE_UNAVAILABLE",
        "Frame storage is not configured on this server.",
        503,
      );
    }
    return this.dependencies.storage;
  }

  private async deleteFrameQuietly(
    storage: Pick<ObjectStorage, "put" | "delete">,
    objectKey: string,
  ): Promise<void> {
    try {
      await storage.delete(objectKey);
    } catch {
      // The import is already inactive; a stray object is cleaned up by the
      // media deletion job in a later pass.
    }
  }

  async requestRun(id: string): Promise<VideoImportView> {
    const record = await this.get(id);
    if (!ACTIVE_STATUSES.has(record.status)) {
      throw new AppError("VIDEO_IMPORT_NOT_ACTIVE", "This video import is no longer running.", 409);
    }

    // A processing import is already owned by a worker, so the request is a
    // no-op. A queued one needs its source before the on-demand cron can
    // start, except for YouTube, where the worker downloads it itself.
    if (record.status !== "processing" && record.sourceKind !== "youtube_url") {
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

function safeFilename(value: string): string {
  return (value.split(/[\\/]/).pop() ?? "").trim().slice(0, 500);
}

function frameFilename(sourceFilename: string, position: number): string {
  const base = sourceFilename.replace(/\.[^.]+$/, "");
  return `${base}-${(position + 1).toString().padStart(4, "0")}.webp`;
}

function isUniqueViolationOn(error: unknown, constraint: string): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const constraintName = "constraint" in error ? String(error.constraint) : "";
  const message = "message" in error ? String(error.message) : String(error);
  return (code === "23505" || message.includes("duplicate key"))
    && (constraintName === constraint || message.includes(constraint));
}

function isActiveSourceConflict(error: unknown): boolean {
  return isUniqueViolationOn(error, "video_imports_active_source_unique")
    || isUniqueViolationOn(error, "video_imports_active_remote_unique")
    || isUniqueViolationOn(error, "video_imports_active_youtube_unique");
}

const YOUTUBE_ERROR_STATUS: Record<string, 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503> = {
  YOUTUBE_NOT_CONFIGURED: 503,
  YOUTUBE_URL_INVALID: 400,
  YOUTUBE_PLAYLIST_UNSUPPORTED: 400,
  YOUTUBE_LIVE_URL_UNSUPPORTED: 400,
  YOUTUBE_LIVE_UNSUPPORTED: 400,
  YOUTUBE_UNAVAILABLE: 404,
  YOUTUBE_AUTH_REQUIRED: 503,
  YOUTUBE_TOO_LONG: 400,
  YOUTUBE_DURATION_UNKNOWN: 400,
  YOUTUBE_SUBTITLES_UNAVAILABLE: 400,
  YOUTUBE_RATE_LIMITED: 429,
  YOUTUBE_CAPTION_TRACK_NOT_FOUND: 400,
  YOUTUBE_JS_CHALLENGE_FAILED: 503,
  YOUTUBE_FORMAT_UNAVAILABLE: 400,
  YOUTUBE_DOWNLOAD_TOO_LARGE: 413,
  YOUTUBE_DOWNLOAD_FAILED: 503,
  YOUTUBE_PROBE_FAILED: 400,
  YOUTUBE_TIMEOUT: 503,
};

function mapYouTubeCookieError(error: unknown): AppError {
  if (error instanceof YouTubeCookieError) {
    const status = error.code === "YOUTUBE_COOKIES_INVALID"
      ? 400
      : error.code === "YOUTUBE_COOKIES_TOO_LARGE"
        ? 413
        : error.code === "YOUTUBE_COOKIES_READ_ONLY"
          ? 409
          : error.code === "YOUTUBE_COOKIES_NOT_CONFIGURED"
            ? 503
            : 500;
    return new AppError(error.code, error.message, status);
  }
  if (error instanceof AppError) return error;
  return new AppError(
    "YOUTUBE_COOKIES_IO",
    "The YouTube cookie file could not be updated.",
    500,
  );
}

function mapYouTubeError(error: unknown): AppError {
  if (error instanceof YouTubeUrlError) {
    return new AppError(error.code, error.message, 400);
  }
  if (error instanceof YouTubeError) {
    return new AppError(
      error.code,
      error.message,
      YOUTUBE_ERROR_STATUS[error.code] ?? 400,
    );
  }
  if (error instanceof Error && error.message.startsWith("YOUTUBE_TOO_MANY_CUES")) {
    return new AppError("YOUTUBE_TOO_MANY_CUES", error.message.replace(/^YOUTUBE_TOO_MANY_CUES:\s*/, ""), 400);
  }
  if (error instanceof AppError) return error;
  return new AppError(
    "YOUTUBE_INSPECTION_FAILED",
    error instanceof Error ? error.message : "The YouTube video could not be inspected.",
    503,
  );
}

import { and, asc, count, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  captureSessions,
  captureUploadBatches,
  captures,
  videoCueStatusValues,
  videoCues,
  videoImports,
  videoImportStatusValues,
  videoSourceKindValues,
  videoSubtitleOriginValues,
  videoSubtitleSourceValues,
} from "../../db/schema";
import { imagePolicy } from "../../infrastructure/image/image-policy";

type VideoImportTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type VideoImportStatus = (typeof videoImportStatusValues)[number];
export type VideoCueStatus = (typeof videoCueStatusValues)[number];
export type VideoSubtitleSource = (typeof videoSubtitleSourceValues)[number];
export type VideoSubtitleOrigin = (typeof videoSubtitleOriginValues)[number];
export type VideoSourceKind = (typeof videoSourceKindValues)[number];
export type VideoImportRecord = typeof videoImports.$inferSelect;
export type VideoCueRecord = typeof videoCues.$inferSelect;
export type VideoImportView = VideoImportRecord & { sessionName: string | null };

export type NewVideoCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type CreateVideoImportInput = {
  id: string;
  captureSessionId: string | null;
  userId?: string | null;
  sourceKind?: VideoSourceKind;
  deviceName?: string | null;
  clientRequestId?: string | null;
  sourceFilename: string;
  sourceSizeBytes: number;
  sourceTitle: string | null;
  sourceUrl?: string | null;
  sourceVideoId?: string | null;
  sourceChannel?: string | null;
  sourceDurationMs?: number | null;
  playableInEmbed?: boolean | null;
  videoHeight?: number | null;
  subtitleSource: VideoSubtitleSource;
  subtitleTrackIndex: number | null;
  subtitleLanguage: string | null;
  subtitleFilename: string | null;
  subtitleOrigin?: VideoSubtitleOrigin | null;
  subtitleTranslated?: boolean;
  offsetMs: number;
  burnSubtitle: boolean;
  captureFrames?: boolean;
  cues?: NewVideoCue[];
};

export type VideoCueListInput = {
  importId: string;
  status: "pending" | "failed" | "all";
  afterPosition: number;
  limit: number;
};

export type VideoCueListPage = {
  cues: VideoCueRecord[];
  nextPosition: number | null;
};

export type ClaimedVideoCue = {
  import: VideoImportRecord;
  cue: VideoCueRecord;
};

export type RecordVideoCaptureInput = {
  importId: string;
  cueId: string;
  objectKey: string;
  originalFilename: string;
  byteSize: number;
  width: number;
  height: number;
};

export type RecordVideoCueResult =
  | { status: "recorded"; importCompleted: boolean; processedCues: number; totalCues: number }
  | { status: "duplicate"; importCompleted: boolean; processedCues: number; totalCues: number }
  | { status: "inactive" };

export interface VideoImportRepository {
  create(input: CreateVideoImportInput): Promise<VideoImportView>;
  findById(id: string): Promise<VideoImportView | null>;
  findByClientRequestId(userId: string, clientRequestId: string): Promise<VideoImportView | null>;
  listActive(input?: { captureSessionId?: string; userId?: string }): Promise<VideoImportView[]>;
  listRecent(input?: { captureSessionId?: string; userId?: string; hours?: number }): Promise<VideoImportView[]>;
  listCaptureIds(id: string): Promise<string[]>;
  listStaleSources(olderThan: Date): Promise<VideoImportRecord[]>;
  findNextActive(input?: { requestedOnly?: boolean }): Promise<VideoImportRecord | null>;
  prepare(id: string, cues: NewVideoCue[]): Promise<{ status: "prepared"; totalCues: number } | { status: "inactive" }>;
  /**
   * Records the finished download on an import that is still active. Returns
   * false when the import was canceled or deleted while yt-dlp was running, so
   * the worker can stop before preparing cues for an import nobody owns.
   */
  markDownloaded(
    id: string,
    input: { filename: string; sizeBytes: number; downloadedAt?: Date },
  ): Promise<boolean>;
  /**
   * Finishes a timestamp-only YouTube import: one `moment` capture per cue,
   * no media download, no rendering. Idempotent so a retry can call it again.
   */
  completeMomentImport(
    id: string,
  ): Promise<{ status: "completed"; totalCues: number; createdCount: number } | { status: "inactive" }>;
  resetInterruptedCues(): Promise<number>;
  claimNextCue(id: string): Promise<ClaimedVideoCue | "inactive" | "done">;
  captureExists(cueId: string): Promise<boolean>;
  findCue(importId: string, cueId: string): Promise<VideoCueRecord | null>;
  listCues(input: VideoCueListInput): Promise<VideoCueListPage>;
  markProcessing(id: string): Promise<VideoImportView | null>;
  touchActivity(id: string): Promise<void>;
  recordCapture(input: RecordVideoCaptureInput): Promise<RecordVideoCueResult>;
  recordExistingCapture(importId: string, cueId: string): Promise<RecordVideoCueResult>;
  recordCueFailure(importId: string, cueId: string, message: string): Promise<RecordVideoCueResult>;
  finalize(id: string): Promise<VideoImportRecord | null>;
  markFailed(id: string, message: string): Promise<void>;
  markSourceDeleted(id: string): Promise<void>;
  cancel(id: string): Promise<VideoImportView | null>;
  requestRun(id: string): Promise<VideoImportView | null>;
  resetFailedCues(id: string, mode?: "server" | "remote"): Promise<VideoImportView | null>;
  retryYouTube(id: string): Promise<VideoImportView | null>;
}

const ACTIVE_STATUSES: VideoImportStatus[] = ["queued", "preparing", "processing"];

const importViewSelection = {
  id: videoImports.id,
  captureSessionId: videoImports.captureSessionId,
  uploadBatchId: videoImports.uploadBatchId,
  userId: videoImports.userId,
  sourceKind: videoImports.sourceKind,
  deviceName: videoImports.deviceName,
  clientRequestId: videoImports.clientRequestId,
  lastActivityAt: videoImports.lastActivityAt,
  sourceFilename: videoImports.sourceFilename,
  sourceSizeBytes: videoImports.sourceSizeBytes,
  sourceTitle: videoImports.sourceTitle,
  sourceUrl: videoImports.sourceUrl,
  sourceVideoId: videoImports.sourceVideoId,
  sourceChannel: videoImports.sourceChannel,
  sourceDurationMs: videoImports.sourceDurationMs,
  playableInEmbed: videoImports.playableInEmbed,
  videoHeight: videoImports.videoHeight,
  downloadedAt: videoImports.downloadedAt,
  subtitleSource: videoImports.subtitleSource,
  subtitleTrackIndex: videoImports.subtitleTrackIndex,
  subtitleLanguage: videoImports.subtitleLanguage,
  subtitleFilename: videoImports.subtitleFilename,
  subtitleOrigin: videoImports.subtitleOrigin,
  subtitleTranslated: videoImports.subtitleTranslated,
  status: videoImports.status,
  totalCues: videoImports.totalCues,
  processedCues: videoImports.processedCues,
  failedCues: videoImports.failedCues,
  skippedCues: videoImports.skippedCues,
  offsetMs: videoImports.offsetMs,
  burnSubtitle: videoImports.burnSubtitle,
  captureFrames: videoImports.captureFrames,
  errorMessage: videoImports.errorMessage,
  createdAt: videoImports.createdAt,
  updatedAt: videoImports.updatedAt,
  startedAt: videoImports.startedAt,
  completedAt: videoImports.completedAt,
  sourceDeletedAt: videoImports.sourceDeletedAt,
  runRequestedAt: videoImports.runRequestedAt,
  sessionName: captureSessions.name,
};

export class DrizzleVideoImportRepository implements VideoImportRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateVideoImportInput): Promise<VideoImportView> {
    await this.db.transaction(async (tx) => {
      const cues = input.cues ?? [];
      let uploadBatchId: string | null = null;
      if (cues.length > 0) {
        uploadBatchId = crypto.randomUUID();
        await tx.insert(captureUploadBatches).values({
          id: uploadBatchId,
          captureSessionId: input.captureSessionId,
          expectedCount: cues.length,
        });
      }

      await tx.insert(videoImports).values({
        id: input.id,
        captureSessionId: input.captureSessionId,
        uploadBatchId,
        userId: input.userId ?? null,
        sourceKind: input.sourceKind ?? "server_inbox",
        deviceName: input.deviceName ?? null,
        clientRequestId: input.clientRequestId ?? null,
        lastActivityAt: input.sourceKind === "device_remote" ? new Date() : null,
        sourceFilename: input.sourceFilename,
        sourceSizeBytes: input.sourceSizeBytes,
        sourceTitle: input.sourceTitle,
        sourceUrl: input.sourceUrl ?? null,
        sourceVideoId: input.sourceVideoId ?? null,
        sourceChannel: input.sourceChannel ?? null,
        sourceDurationMs: input.sourceDurationMs ?? null,
        playableInEmbed: input.playableInEmbed ?? null,
        videoHeight: input.videoHeight ?? null,
        subtitleSource: input.subtitleSource,
        subtitleTrackIndex: input.subtitleTrackIndex,
        subtitleLanguage: input.subtitleLanguage,
        subtitleFilename: input.subtitleFilename,
        subtitleOrigin: input.subtitleOrigin ?? null,
        subtitleTranslated: input.subtitleTranslated ?? false,
        offsetMs: input.offsetMs,
        burnSubtitle: input.burnSubtitle,
        captureFrames: input.captureFrames ?? true,
        totalCues: cues.length,
      });

      if (cues.length > 0) {
        await this.insertCues(tx, input.id, cues);
      }
    });

    const created = await this.findById(input.id);
    if (!created) throw new Error("Video import could not be read after creation.");
    return created;
  }

  async findById(id: string): Promise<VideoImportView | null> {
    const [record] = await this.db
      .select(importViewSelection)
      .from(videoImports)
      .leftJoin(captureSessions, eq(videoImports.captureSessionId, captureSessions.id))
      .where(eq(videoImports.id, id))
      .limit(1);
    return record ?? null;
  }

  async findByClientRequestId(userId: string, clientRequestId: string): Promise<VideoImportView | null> {
    const [record] = await this.db
      .select(importViewSelection)
      .from(videoImports)
      .leftJoin(captureSessions, eq(videoImports.captureSessionId, captureSessions.id))
      .where(and(
        eq(videoImports.userId, userId),
        eq(videoImports.clientRequestId, clientRequestId),
      ))
      .limit(1);
    return record ?? null;
  }

  async listActive(input?: { captureSessionId?: string; userId?: string }): Promise<VideoImportView[]> {
    return this.db
      .select(importViewSelection)
      .from(videoImports)
      .leftJoin(captureSessions, eq(videoImports.captureSessionId, captureSessions.id))
      .where(and(
        inArray(videoImports.status, ACTIVE_STATUSES),
        input?.captureSessionId ? eq(videoImports.captureSessionId, input.captureSessionId) : undefined,
        input?.userId ? ownedBy(input.userId) : undefined,
      ))
      .orderBy(asc(videoImports.createdAt), asc(videoImports.id));
  }

  async listRecent(input?: { captureSessionId?: string; userId?: string; hours?: number }): Promise<VideoImportView[]> {
    const since = new Date(Date.now() - (input?.hours ?? 24) * 3_600_000);
    return this.db
      .select(importViewSelection)
      .from(videoImports)
      .leftJoin(captureSessions, eq(videoImports.captureSessionId, captureSessions.id))
      .where(and(
        or(
          inArray(videoImports.status, ACTIVE_STATUSES),
          gte(videoImports.updatedAt, since),
        ),
        input?.captureSessionId ? eq(videoImports.captureSessionId, input.captureSessionId) : undefined,
        input?.userId ? ownedBy(input.userId) : undefined,
      ))
      .orderBy(asc(videoImports.createdAt), asc(videoImports.id));
  }

  async listCaptureIds(id: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: captures.id })
      .from(captures)
      .innerJoin(videoCues, eq(videoCues.id, captures.id))
      .where(eq(videoCues.videoImportId, id));
    return rows.map((row) => row.id);
  }

  async listStaleSources(olderThan: Date): Promise<VideoImportRecord[]> {
    const active = await this.listActive();
    const activeNames = new Set(
      active
        .filter((record) => record.sourceKind === "server_inbox")
        .map((record) => record.sourceFilename),
    );
    const rows = await this.db
      .select()
      .from(videoImports)
      .where(and(
        inArray(videoImports.status, ["completed", "failed", "canceled"]),
        or(
          and(
            eq(videoImports.sourceKind, "server_inbox"),
            gte(videoImports.failedCues, 1),
          ),
          // YouTube sources live in a per-import folder and must never linger
          // after an import is finished, even when it failed before any cue ran.
          eq(videoImports.sourceKind, "youtube_url"),
        ),
        isNull(videoImports.sourceDeletedAt),
        lt(videoImports.updatedAt, olderThan),
      ))
      .orderBy(asc(videoImports.updatedAt));
    return rows.filter((record) =>
      record.sourceKind !== "server_inbox" || !activeNames.has(record.sourceFilename)
    );
  }

  async findNextActive(input?: { requestedOnly?: boolean }): Promise<VideoImportRecord | null> {
    const [record] = await this.db
      .select()
      .from(videoImports)
      .where(and(
        inArray(videoImports.status, ACTIVE_STATUSES),
        inArray(videoImports.sourceKind, ["server_inbox", "youtube_url"]),
        input?.requestedOnly ? isNotNull(videoImports.runRequestedAt) : undefined,
      ))
      // Requested imports jump the queue for the nightly worker too, but keep
      // the normal oldest-first order otherwise.
      .orderBy(
        sql`${videoImports.runRequestedAt} asc nulls last`,
        asc(videoImports.createdAt),
        asc(videoImports.id),
      )
      .limit(1);
    return record ?? null;
  }

  async prepare(id: string, cues: NewVideoCue[]): Promise<{ status: "prepared"; totalCues: number } | { status: "inactive" }> {
    if (cues.length === 0) throw new Error("A video import needs at least one cue.");
    return this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (!record || (record.status !== "queued" && record.status !== "preparing")) {
        return { status: "inactive" as const };
      }
      if (record.totalCues > 0) {
        return { status: "prepared" as const, totalCues: record.totalCues };
      }

      const uploadBatchId = crypto.randomUUID();
      await tx.insert(captureUploadBatches).values({
        id: uploadBatchId,
        captureSessionId: record.captureSessionId,
        expectedCount: cues.length,
      });
      await this.insertCues(tx, id, cues);
      await tx
        .update(videoImports)
        .set({
          uploadBatchId,
          totalCues: cues.length,
          processedCues: 0,
          failedCues: 0,
          skippedCues: 0,
          status: "processing",
          errorMessage: null,
          startedAt: record.startedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(videoImports.id, id));
      return { status: "prepared" as const, totalCues: cues.length };
    });
  }

  async markDownloaded(
    id: string,
    input: { filename: string; sizeBytes: number; downloadedAt?: Date },
  ): Promise<boolean> {
    const now = input.downloadedAt ?? new Date();
    const updated = await this.db
      .update(videoImports)
      .set({
        sourceFilename: input.filename,
        sourceSizeBytes: input.sizeBytes,
        downloadedAt: now,
        updatedAt: now,
      })
      .where(and(eq(videoImports.id, id), inArray(videoImports.status, ACTIVE_STATUSES)))
      .returning({ id: videoImports.id });
    return updated.length > 0;
  }

  async completeMomentImport(
    id: string,
  ): Promise<{ status: "completed"; totalCues: number; createdCount: number } | { status: "inactive" }> {
    return this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (!record) return { status: "inactive" as const };
      if (record.status === "completed") {
        return { status: "completed" as const, totalCues: record.totalCues, createdCount: 0 };
      }
      if (
        record.status !== "queued"
        && record.status !== "preparing"
        && record.status !== "processing"
      ) {
        return { status: "inactive" as const };
      }
      if (record.sourceKind !== "youtube_url" || record.captureFrames) {
        return { status: "inactive" as const };
      }

      const cues = await tx
        .select()
        .from(videoCues)
        .where(eq(videoCues.videoImportId, id))
        .orderBy(asc(videoCues.position))
        .for("update");
      if (cues.length === 0) return { status: "inactive" as const };

      const now = new Date();
      const momentCaptures = cues.map((cue) => ({
        id: cue.id,
        captureSessionId: record.captureSessionId,
        uploadBatchId: record.uploadBatchId,
        batchPosition: cue.position,
        status: "inbox" as const,
        kind: "moment" as const,
        textContent: null,
        subtitleStartMs: cue.startMs,
        subtitleEndMs: cue.endMs,
        objectKey: null,
        originalFilename: null,
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        mediaVersion: 1,
        contentHash: null,
        contextText: cue.text,
        contextSource: record.subtitleOrigin === "auto" ? "subtitle_auto" as const : "subtitle" as const,
        ocrStatus: "not_applicable" as const,
        ocrText: null,
        sourceType: "YouTube",
        sourceTitle: record.sourceTitle,
        sourceDetail: record.sourceChannel,
        sourceUrl: youtubeTimestampUrl(record, cue.startMs),
      }));
      // PostgreSQL rejects a single statement above 65,535 bind parameters.
      // A long video can produce thousands of cues, so insert in chunks.
      let createdCount = 0;
      for (let index = 0; index < momentCaptures.length; index += 500) {
        const inserted = await tx
          .insert(captures)
          .values(momentCaptures.slice(index, index + 500))
          .onConflictDoNothing({ target: captures.id })
          .returning({ id: captures.id });
        createdCount += inserted.length;
      }

      await tx
        .update(videoCues)
        .set({ status: "completed", errorMessage: null, completedAt: now, updatedAt: now })
        .where(and(
          eq(videoCues.videoImportId, id),
          inArray(videoCues.status, ["pending", "processing"]),
        ));

      await tx
        .update(videoImports)
        .set({
          totalCues: cues.length,
          processedCues: cues.length,
          failedCues: 0,
          skippedCues: 0,
          status: "completed",
          errorMessage: null,
          startedAt: record.startedAt ?? now,
          completedAt: record.completedAt ?? now,
          updatedAt: now,
        })
        .where(eq(videoImports.id, id));

      return { status: "completed" as const, totalCues: cues.length, createdCount };
    });
  }

  async resetInterruptedCues(): Promise<number> {
    const activeImportIds = this.db
      .select({ id: videoImports.id })
      .from(videoImports)
      .where(and(
        inArray(videoImports.status, ACTIVE_STATUSES),
        inArray(videoImports.sourceKind, ["server_inbox", "youtube_url"]),
      ));
    const reset = await this.db
      .update(videoCues)
      .set({ status: "pending", updatedAt: new Date() })
      .where(and(
        eq(videoCues.status, "processing"),
        inArray(videoCues.videoImportId, activeImportIds),
      ))
      .returning({ id: videoCues.id });
    return reset.length;
  }

  async claimNextCue(id: string): Promise<ClaimedVideoCue | "inactive" | "done"> {
    return this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (!record) return "inactive";
      // A completed import has no work left even though its status is no
      // longer active; the worker calls this once more to settle the run.
      if (record.status === "completed") return "done";
      if (record.status !== "queued" && record.status !== "preparing" && record.status !== "processing") {
        return "inactive";
      }
      if (record.totalCues === 0) return "done";

      // An upload-SRT import is created with cues and status `queued`. Take
      // ownership as soon as a worker claims its first cue.
      let claimedImport = record;
      if (record.status === "queued" || record.status === "preparing") {
        const [started] = await tx
          .update(videoImports)
          .set({ status: "processing", startedAt: record.startedAt ?? new Date(), updatedAt: new Date() })
          .where(eq(videoImports.id, id))
          .returning();
        if (started) claimedImport = started;
      }

      const [cue] = await tx
        .select()
        .from(videoCues)
        .where(and(eq(videoCues.videoImportId, id), eq(videoCues.status, "pending")))
        .orderBy(asc(videoCues.position))
        .for("update")
        .limit(1);
      if (!cue) return "done";

      const [claimed] = await tx
        .update(videoCues)
        .set({
          status: "processing",
          attempts: cue.attempts + 1,
          errorMessage: null,
          updatedAt: new Date(),
        })
        .where(eq(videoCues.id, cue.id))
        .returning();
      if (!claimed) return "done";
      return { import: claimedImport, cue: claimed };
    });
  }

  async captureExists(cueId: string): Promise<boolean> {
    const [capture] = await this.db
      .select({ id: captures.id })
      .from(captures)
      .where(eq(captures.id, cueId))
      .limit(1);
    return Boolean(capture);
  }

  async findCue(importId: string, cueId: string): Promise<VideoCueRecord | null> {
    const [cue] = await this.db
      .select()
      .from(videoCues)
      .where(and(eq(videoCues.id, cueId), eq(videoCues.videoImportId, importId)))
      .limit(1);
    return cue ?? null;
  }

  async listCues(input: VideoCueListInput): Promise<VideoCueListPage> {
    const rows = await this.db
      .select()
      .from(videoCues)
      .where(and(
        eq(videoCues.videoImportId, input.importId),
        gt(videoCues.position, input.afterPosition),
        input.status === "all" ? undefined : eq(videoCues.status, input.status),
      ))
      .orderBy(asc(videoCues.position))
      .limit(input.limit + 1);
    const page = rows.slice(0, input.limit);
    return {
      cues: page,
      nextPosition: rows.length > input.limit ? (page[page.length - 1]?.position ?? null) : null,
    };
  }

  async markProcessing(id: string): Promise<VideoImportView | null> {
    const now = new Date();
    const [updated] = await this.db
      .update(videoImports)
      .set({
        status: "processing",
        startedAt: sql`coalesce(${videoImports.startedAt}, ${now})`,
        lastActivityAt: now,
        updatedAt: now,
      })
      .where(and(
        eq(videoImports.id, id),
        eq(videoImports.sourceKind, "device_remote"),
        inArray(videoImports.status, ACTIVE_STATUSES),
      ))
      .returning({ id: videoImports.id });
    if (!updated) return null;
    return this.findById(id);
  }

  async touchActivity(id: string): Promise<void> {
    const now = new Date();
    await this.db
      .update(videoImports)
      .set({ lastActivityAt: now, updatedAt: now })
      .where(eq(videoImports.id, id));
  }

  async recordCapture(input: RecordVideoCaptureInput): Promise<RecordVideoCueResult> {
    return this.db.transaction(async (tx) => {
      const locked = await this.lockImportAndCue(tx, input.importId, input.cueId);
      if (!locked) return { status: "inactive" };
      const { record, cue } = locked;
      if (cue.status === "completed") {
        return {
          status: "duplicate",
          importCompleted: record.status === "completed",
          processedCues: record.processedCues,
          totalCues: record.totalCues,
        };
      }
      if (record.status !== "processing") return { status: "inactive" };

      const sourceKind = record.sourceKind;
      const isYouTube = sourceKind === "youtube_url";
      await tx
        .insert(captures)
        .values({
          id: cue.id,
          captureSessionId: record.captureSessionId,
          uploadBatchId: record.uploadBatchId,
          batchPosition: cue.position,
          status: "inbox",
          kind: "image",
          textContent: null,
          subtitleStartMs: cue.startMs,
          subtitleEndMs: cue.endMs,
          objectKey: input.objectKey,
          originalFilename: input.originalFilename,
          mimeType: "image/webp",
          byteSize: input.byteSize,
          width: input.width,
          height: input.height,
          mediaVersion: imagePolicy.mediaVersion,
          contentHash: null,
          contextText: cue.text,
          contextSource: isYouTube && record.subtitleOrigin === "auto" ? "subtitle_auto" : "subtitle",
          ocrStatus: "not_applicable",
          ocrText: null,
          sourceType: isYouTube ? "YouTube" : "film",
          sourceTitle: record.sourceTitle,
          sourceDetail: isYouTube ? record.sourceChannel : null,
          sourceUrl: isYouTube ? youtubeTimestampUrl(record, cue.startMs) : null,
        })
        .onConflictDoNothing({ target: captures.id });

      return this.finishCue(tx, record, cue, "completed");
    });
  }

  async recordExistingCapture(importId: string, cueId: string): Promise<RecordVideoCueResult> {
    return this.db.transaction(async (tx) => {
      const locked = await this.lockImportAndCue(tx, importId, cueId);
      if (!locked) return { status: "inactive" };
      const { record, cue } = locked;
      if (cue.status === "completed") {
        return {
          status: "duplicate",
          importCompleted: record.status === "completed",
          processedCues: record.processedCues,
          totalCues: record.totalCues,
        };
      }
      if (record.status !== "processing") return { status: "inactive" };
      return this.finishCue(tx, record, cue, "completed");
    });
  }

  async recordCueFailure(importId: string, cueId: string, message: string): Promise<RecordVideoCueResult> {
    return this.db.transaction(async (tx) => {
      const locked = await this.lockImportAndCue(tx, importId, cueId);
      if (!locked) return { status: "inactive" };
      const { record, cue } = locked;
      if (cue.status === "completed" || cue.status === "failed") {
        return {
          status: "duplicate",
          importCompleted: record.status === "completed",
          processedCues: record.processedCues,
          totalCues: record.totalCues,
        };
      }
      if (record.status !== "processing") return { status: "inactive" };

      const now = new Date();
      await tx
        .update(videoCues)
        .set({ status: "failed", errorMessage: message.slice(0, 2_000), updatedAt: now })
        .where(eq(videoCues.id, cue.id));
      const processedCues = record.processedCues + 1;
      const importCompleted = processedCues >= record.totalCues;
      await tx
        .update(videoImports)
        .set({
          processedCues,
          failedCues: record.failedCues + 1,
          status: importCompleted ? "completed" : "processing",
          completedAt: importCompleted ? now : null,
          updatedAt: now,
        })
        .where(eq(videoImports.id, importId));
      return { status: "recorded", importCompleted, processedCues, totalCues: record.totalCues };
    });
  }

  async finalize(id: string): Promise<VideoImportRecord | null> {
    return this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (!record) return null;
      if (record.status !== "processing" && record.status !== "queued") return record;

      const [remaining] = await tx
        .select({ pending: count() })
        .from(videoCues)
        .where(and(
          eq(videoCues.videoImportId, id),
          inArray(videoCues.status, ["pending", "processing"]),
        ));
      if ((remaining?.pending ?? 0) > 0) return record;

      const [updated] = await tx
        .update(videoImports)
        .set({
          status: "completed",
          completedAt: record.completedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(videoImports.id, id))
        .returning();
      return updated ?? record;
    });
  }

  async markFailed(id: string, message: string): Promise<void> {
    await this.db
      .update(videoImports)
      .set({
        status: "failed",
        errorMessage: message.slice(0, 4_000),
        updatedAt: new Date(),
      })
      .where(and(eq(videoImports.id, id), inArray(videoImports.status, ACTIVE_STATUSES)));
  }

  async markSourceDeleted(id: string): Promise<void> {
    await this.db
      .update(videoImports)
      .set({ sourceDeletedAt: new Date(), updatedAt: new Date() })
      .where(eq(videoImports.id, id));
  }

  async cancel(id: string): Promise<VideoImportView | null> {
    await this.db
      .update(videoImports)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(and(eq(videoImports.id, id), inArray(videoImports.status, ACTIVE_STATUSES)));
    return this.findById(id);
  }

  async requestRun(id: string): Promise<VideoImportView | null> {
    const [updated] = await this.db
      .update(videoImports)
      .set({ runRequestedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(videoImports.id, id), inArray(videoImports.status, ACTIVE_STATUSES)))
      .returning({ id: videoImports.id });
    if (!updated) return null;
    return this.findById(id);
  }

  async resetFailedCues(id: string, mode: "server" | "remote" = "server"): Promise<VideoImportView | null> {    await this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (!record || (record.status !== "completed" && record.status !== "failed")) return;

      const now = new Date();
      await tx
        .update(videoCues)
        .set({ status: "pending", attempts: 0, errorMessage: null, updatedAt: now })
        .where(and(eq(videoCues.videoImportId, id), eq(videoCues.status, "failed")));

      const grouped = await tx
        .select({ status: videoCues.status, total: count() })
        .from(videoCues)
        .where(eq(videoCues.videoImportId, id))
        .groupBy(videoCues.status);
      const totalFor = (status: VideoCueStatus) => grouped.find((row) => row.status === status)?.total ?? 0;
      const failed = totalFor("failed");
      const skipped = totalFor("skipped");
      const completed = totalFor("completed");
      await tx
        .update(videoImports)
        .set({
          processedCues: completed + failed + skipped,
          failedCues: failed,
          skippedCues: skipped,
          // A remote retry is picked up by the phone's next cue listing, so the
          // import goes back to `queued` instead of pretending a worker owns it.
          status: mode === "remote" ? "queued" : "processing",
          errorMessage: null,
          completedAt: null,
          runRequestedAt: mode === "remote" ? null : now,
          updatedAt: now,
        })
        .where(eq(videoImports.id, id));
    });
    return this.findById(id);
  }

  /**
   * A YouTube import can fail before any cue exists (download, captions, probe),
   * so its retry cannot depend on `failed_cues > 0`. Reset whatever failed and
   * put the import back in the queue; the worker re-downloads when needed.
   */
  async retryYouTube(id: string): Promise<VideoImportView | null> {
    await this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(videoImports)
        .where(eq(videoImports.id, id))
        .for("update")
        .limit(1);
      if (
        !record
        || record.sourceKind !== "youtube_url"
        || (record.status !== "completed" && record.status !== "failed")
      ) {
        return;
      }

      const now = new Date();
      await tx
        .update(videoCues)
        .set({ status: "pending", attempts: 0, errorMessage: null, updatedAt: now })
        .where(and(eq(videoCues.videoImportId, id), eq(videoCues.status, "failed")));

      const grouped = await tx
        .select({ status: videoCues.status, total: count() })
        .from(videoCues)
        .where(eq(videoCues.videoImportId, id))
        .groupBy(videoCues.status);
      const totalFor = (status: VideoCueStatus) => grouped.find((row) => row.status === status)?.total ?? 0;
      const failed = totalFor("failed");
      const skipped = totalFor("skipped");
      const completed = totalFor("completed");
      await tx
        .update(videoImports)
        .set({
          processedCues: completed + failed + skipped,
          failedCues: failed,
          skippedCues: skipped,
          status: "queued",
          errorMessage: null,
          completedAt: null,
          sourceDeletedAt: null,
          runRequestedAt: now,
          updatedAt: now,
        })
        .where(eq(videoImports.id, id));
    });
    return this.findById(id);
  }

  private async insertCues(
    tx: VideoImportTransaction,
    importId: string,
    cues: NewVideoCue[],
  ): Promise<void> {
    for (let index = 0; index < cues.length; index += 500) {
      const chunk = cues.slice(index, index + 500);
      await tx.insert(videoCues).values(chunk.map((cue) => ({
        id: cue.id,
        videoImportId: importId,
        position: cue.position,
        startMs: cue.startMs,
        endMs: cue.endMs,
        text: cue.text,
      })));
    }
  }

  private async lockImportAndCue(
    tx: VideoImportTransaction,
    importId: string,
    cueId: string,
  ): Promise<{ record: VideoImportRecord; cue: VideoCueRecord } | null> {
    const [record] = await tx
      .select()
      .from(videoImports)
      .where(eq(videoImports.id, importId))
      .for("update")
      .limit(1);
    if (!record) return null;
    const [cue] = await tx
      .select()
      .from(videoCues)
      .where(and(eq(videoCues.id, cueId), eq(videoCues.videoImportId, importId)))
      .for("update")
      .limit(1);
    if (!cue) return null;
    return { record, cue };
  }

  private async finishCue(
    tx: VideoImportTransaction,
    record: VideoImportRecord,
    cue: VideoCueRecord,
    status: "completed" | "skipped",
  ): Promise<RecordVideoCueResult> {
    const now = new Date();
    await tx
      .update(videoCues)
      .set({ status, errorMessage: null, completedAt: now, updatedAt: now })
      .where(eq(videoCues.id, cue.id));
    const processedCues = record.processedCues + 1;
    const importCompleted = processedCues >= record.totalCues;
    await tx
      .update(videoImports)
      .set({
        processedCues,
        skippedCues: status === "skipped" ? record.skippedCues + 1 : record.skippedCues,
        status: importCompleted ? "completed" : "processing",
        completedAt: importCompleted ? now : null,
        updatedAt: now,
      })
      .where(eq(videoImports.id, record.id));
    return { status: "recorded", importCompleted, processedCues, totalCues: record.totalCues };
  }
}

/**
 * Imports created before ownership existed have `user_id = null`. They stay
 * visible to every signed-in account, which matches the previous behaviour.
 */
function ownedBy(userId: string) {
  return or(eq(videoImports.userId, userId), isNull(videoImports.userId));
}

function youtubeTimestampUrl(record: VideoImportRecord, startMs: number): string | null {
  if (!record.sourceVideoId) return record.sourceUrl;
  const seconds = Math.max(0, Math.floor(startMs / 1_000));
  return `https://www.youtube.com/watch?v=${record.sourceVideoId}&t=${seconds}s`;
}

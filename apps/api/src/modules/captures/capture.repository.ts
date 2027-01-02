import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  captures,
  captureMedia,
  captureMergeSnapshots,
  captureSessions,
  captureThreadItems,
  captureUploadBatches,
  encounters,
  mediaDeletionJobs,
  subtitleCues,
  videoCues,
  videoImports,
  captureKindValues,
  captureStatusValues,
  captureFrameStatusValues,
  contextSourceValues,
  ocrStatusValues,
  type CaptureMergeSnapshot,
  type CaptureMergeSnapshotData,
  type PdfTextSpan,
} from "../../db/schema";

export type { PdfTextSpan };
import { escapeLikePattern } from "../../lib/sql";
import { imagePolicy } from "../../infrastructure/image/image-policy";
import { DEFAULT_SUBTITLE_CONTEXT_LIMIT, MAX_SUBTITLE_CONTEXT_LIMIT } from "./capture-merge";
import { captureSearchTokens } from "./capture-search";

export type CaptureStatus = (typeof captureStatusValues)[number];
export type CaptureKind = (typeof captureKindValues)[number];
export type CaptureFrameStatus = (typeof captureFrameStatusValues)[number];
export type ContextSource = (typeof contextSourceValues)[number];
export type OcrStatus = (typeof ocrStatusValues)[number];

export type CaptureSort = "default" | "oldest" | "newest" | "random";

export type CaptureCursor = {
  uploadedAt: Date;
  id: string;
  /** Version of the default Inbox ordering. Absent on pre-story-order cursors. */
  v?: number;
  uploadBatchId?: string;
  batchCreatedAt?: Date;
  batchPosition?: number;
  sort?: CaptureSort;
  seed?: string;
  /** Canonical text search that produced this page. */
  query?: string;
};

export type ListCapturesInput = {
  status?: CaptureStatus;
  statuses?: CaptureStatus[];
  hasEncounters?: boolean;
  limit: number;
  cursor?: CaptureCursor;
  captureSessionId?: string | null;
  sort?: CaptureSort;
  seed?: string;
  query?: string;
};

export type NewCapture = {
  id: string;
  kind: CaptureKind;
  textContent: string | null;
  objectKey: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  /** PDF page metadata; set together on rendered PDF pages, absent otherwise. */
  pdfPageNumber?: number | null;
  pdfPageCount?: number | null;
  pdfDocumentName?: string | null;
  pdfPageText?: string | null;
  pdfTextSpans?: PdfTextSpan[] | null;
  mediaVersion?: number | null;
  contentHash: string | null;
  captureSessionId?: string | null;
  uploadBatchId?: string | null;
  batchPosition?: number | null;
  sourceType?: string | null;
  sourceTitle?: string | null;
  sourceUrl?: string | null;
  subtitleStartMs?: number | null;
  subtitleEndMs?: number | null;
};

export type CaptureRecord = NewCapture & {
  kind: CaptureKind;
  textContent: string | null;
  mediaVersion: number;
  status: CaptureStatus;
  uploadedAt: Date;
  updatedAt: Date;
};

export type DuplicateCapture = Pick<CaptureRecord, "id" | "status" | "mimeType" | "byteSize" | "width" | "height" | "uploadedAt">;

export type PdfPageDuplicateLookup = {
  documentName: string;
  pageNumber: number;
  pageCount: number;
  contentHash: string;
};

export type NewTextBatchCapture = {
  id: string;
  position: number;
  textContent: string;
};

export type CreateTextBatchInput = {
  batchId: string;
  captureSessionId: string | null;
  chunks: NewTextBatchCapture[];
  sourceType?: string | null;
  sourceTitle?: string | null;
  sourceUrl?: string | null;
};

export type CreateTextBatchResult = {
  captures: CaptureWithCuration[];
  createdCount: number;
};

export type CaptureWithCuration = Omit<CaptureRecord, "contentHash"> & {
  contentHash: string | null;
  kind: CaptureKind;
  textContent: string | null;
  frameStatus: CaptureFrameStatus | null;
  frameRequestedAt: Date | null;
  frameAttemptedAt: Date | null;
  frameError: string | null;
  contextText: string | null;
  contextSource: ContextSource | null;
  ocrStatus: OcrStatus;
  ocrText: string | null;
  ocrConfidence: number | null;
  ocrWeakWords: number | null;
  ocrAttemptedAt: Date | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
  curatedAt: Date | null;
  captureSessionId: string | null;
  sessionName: string | null;
  uploadBatchId: string | null;
  batchCreatedAt: Date | null;
  batchPosition: number | null;
  /** PDF page metadata; all null except on rendered PDF page images. */
  pdfPageNumber?: number | null;
  pdfPageCount?: number | null;
  pdfDocumentName?: string | null;
  pdfPageText?: string | null;
  pdfTextSpans?: PdfTextSpan[] | null;
  sourceOverrides: {
    sourceType: string | null;
    sourceTitle: string | null;
    sourceDetail: string | null;
    sourceUrl: string | null;
    encounteredAt: Date | null;
  };
  /** Number of frames currently folded into this capture. 0 means no merge. */
  frameCount?: number;
  /** Video import cue metadata; null when the capture has no video cue row. */
  videoImportId?: string | null;
  /** Position of this capture's cue inside its video import, when it has one. */
  videoCuePosition?: number | null;
  /**
   * YouTube embed permission from the owning import. False means the player
   * should link out instead of mounting an iframe. Null for non-YouTube rows.
   */
  playableInEmbed?: boolean | null;
};

/** One ordered paragraph inside a capture's Thread. */
export type CaptureThreadItemRecord = {
  id: string;
  captureId: string;
  position: number;
  text: string;
  translation: string | null;
  startOffset: number | null;
  endOffset: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type SaveThreadItemInput = {
  id?: string | undefined;
  text: string;
  translation?: string | null | undefined;
  startOffset?: number | null | undefined;
  endOffset?: number | null | undefined;
};

export type CaptureFrameRecord = {
  id: string;
  /** True for the frame whose image and Capture row are the merged target. */
  isPrimary: boolean;
  /** Original Capture id; equal to the target id for the primary frame. */
  sourceCaptureId: string;
  /** Null for a timestamp-only moment that was merged before a still existed. */
  objectKey: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  mediaVersion: number;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  contextText: string | null;
  sourceUrl: string | null;
};

export type VideoCueFrame = SubtitleContextCue & {
  videoImportId: string;
};

export type MergeFramesInput = {
  targetId: string;
  sourceIds: string[];
  contextText: string;
  contextSource: ContextSource;
  subtitleStartMs: number;
  subtitleEndMs: number;
  translation: string | null;
  personalNote: string | null;
  sourceUrl: string | null;
  status: CaptureStatus;
};

export type MergedFrames = {
  targetId: string;
  frameCount: number;
  movedEncounterCount: number;
};

export type SubtitleContextCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
  /** Lets the UI offer merge only between frames of the same kind. */
  kind: CaptureKind;
};

/** Nearby cues for one subtitle-backed capture, nearest first on each side. */
export type SubtitleContext = {
  source: "video" | "subtitle";
  current: SubtitleContextCue;
  previous: SubtitleContextCue[];
  next: SubtitleContextCue[];
};

export type MediaBatchRow = {
  id: string;
  objectKey: string;
  byteSize: number;
  mediaVersion: number;
  /** Set on rendered PDF pages, whose media keeps its higher resolution. */
  pdfPageNumber?: number | null;
};

export type ReplaceMediaInput = {
  expectedMediaVersion: number;
  objectKey: string;
  byteSize: number;
  width: number;
  height: number;
  mediaVersion: number;
};

export type ReplacedMedia = Pick<
  CaptureRecord,
  "id" | "objectKey" | "byteSize" | "width" | "height" | "mediaVersion"
>;

export type ReplaceCaptureImageInput = {
  objectKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  mediaVersion: number;
  contentHash: string;
  pdfPageNumber: number | null;
  pdfPageCount: number | null;
  pdfDocumentName: string | null;
  pdfPageText: string | null;
  pdfTextSpans: PdfTextSpan[] | null;
  /** Automatic OCR state for the new image. */
  ocrStatus: Extract<OcrStatus, "pending" | "skipped">;
};

export type ContentMutationFailure =
  | { kind: "not_found" }
  | { kind: "unsupported" }
  | { kind: "merged" };

export type ReplacedCaptureContent = {
  kind: "replaced";
  capture: Pick<
    CaptureRecord,
    "id" | "status" | "mimeType" | "byteSize" | "width" | "height" | "uploadedAt"
  >;
  deletionJobs: Array<{ jobId: string; objectKey: string }>;
};

export type ReplaceCaptureImageResult =
  | ReplacedCaptureContent
  | { kind: "duplicate"; duplicate: DuplicateCapture }
  | ContentMutationFailure;

export type ClearCaptureContentResult =
  | { kind: "cleared"; deletionJobs: Array<{ jobId: string; objectKey: string }> }
  | ContentMutationFailure;

/** An image capture that background OCR may still read. */
export type OcrCandidate = {
  id: string;
  /** Display image key. */
  objectKey: string;
  width: number | null;
  height: number | null;
  ocrStatus: Extract<OcrStatus, "pending" | "failed" | "suggested">;
};

export type ListOcrCandidatesInput = {
  limit: number;
  /** Include captures whose previous OCR attempt failed. */
  retryFailed?: boolean;
  /** Include captures that already hold an unaccepted suggestion. */
  retrySuggested?: boolean;
  /** Restrict the batch to one capture (still only while it is eligible). */
  captureId?: string;
};

export type OcrResultStatus = Extract<OcrStatus, "applied" | "suggested" | "empty" | "failed">;

export type RecordOcrResultInput = {
  status: OcrResultStatus;
  text: string | null;
  confidence: number | null;
  weakWords: number | null;
  attemptedAt: Date;
  /** Fill Context only when it is still empty. */
  applyToContext: boolean;
  /** Allow replacing a row that is already a suggestion (retry runs only). */
  allowSuggested?: boolean;
};

export type RecordedOcrResult = {
  id: string;
  ocrStatus: OcrStatus;
  contextApplied: boolean;
};

export type FrameRequest = {
  id: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  contextText: string | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  /** Selected YouTube quality for the import that owns this cue, when known. */
  videoHeight: number | null;
  frameRequestedAt: Date | null;
  frameAttemptId: string | null;
};

/** A request claimed by a worker. The attempt id fences its completion updates. */
export type ClaimedFrameRequest = FrameRequest & { frameAttemptId: string };

export type CompleteFrameInput = {
  /** Attempt that claimed the row; reclaimed rows reject a late completion. */
  frameAttemptId: string;
  /** Values the frame was rendered from; edits during rendering reject it. */
  sourceUrl: string | null;
  contextText: string | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  objectKey: string;
  originalFilename: string | null;
  byteSize: number;
  width: number;
  height: number;
};

export interface CaptureRepository {
  create(input: NewCapture): Promise<CaptureRecord>;
  createTextBatch(input: CreateTextBatchInput): Promise<CreateTextBatchResult>;
  createImageIfAbsent(input: NewCapture & { contentHash: string }): Promise<CaptureRecord | null>;
  findByContentHash(contentHash: string): Promise<DuplicateCapture | null>;
  /** Legacy PDF pages were stored with their raw image hash; match them by page identity too. */
  findPdfPageByContentHash(input: PdfPageDuplicateLookup): Promise<DuplicateCapture | null>;
  list(input: ListCapturesInput): Promise<CaptureWithCuration[]>;
  countByStatus(input?: { captureSessionId?: string | null; query?: string }): Promise<Record<CaptureStatus, number>>;
  findById(id: string): Promise<CaptureWithCuration | null>;
  listThreadItems(captureId: string): Promise<CaptureThreadItemRecord[]>;
  findThreadItem(captureId: string, itemId: string): Promise<CaptureThreadItemRecord | null>;
  /** Syncs a thread: keeps supplied ids, inserts new rows, deletes missing ones. */
  saveThreadItems(captureId: string, items: SaveThreadItemInput[]): Promise<CaptureThreadItemRecord[] | null>;
  deleteThreadItem(captureId: string, itemId: string): Promise<boolean>;
  findSubtitleContext(captureId: string, limit?: number): Promise<SubtitleContext | null>;
  findVideoCue(captureId: string): Promise<VideoCueFrame | null>;
  listFrames(captureId: string): Promise<CaptureFrameRecord[]>;
  /** Bulk variant used by term timelines so one query covers every capture. */
  listFramesByCaptureIds(captureIds: string[]): Promise<Map<string, CaptureFrameRecord[]>>;
  findFrame(captureId: string, frameId: string): Promise<CaptureFrameRecord | null>;
  mergeFrames(input: MergeFramesInput): Promise<MergedFrames | null>;
  splitFrames(captureId: string): Promise<{ restoredFrameCount: number } | null>;
  update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null>;
  setSession(ids: string[], captureSessionId: string | null, preserveCurrent: boolean): Promise<number>;
  listMediaBatch(input: { maxMediaVersion: number; limit: number; afterId?: string }): Promise<MediaBatchRow[]>;
  replaceMedia(id: string, input: ReplaceMediaInput): Promise<ReplacedMedia | null>;
  replaceCaptureImage(id: string, input: ReplaceCaptureImageInput): Promise<ReplaceCaptureImageResult>;
  clearCaptureContent(id: string): Promise<ClearCaptureContentResult>;
  listOcrCandidates(input: ListOcrCandidatesInput): Promise<OcrCandidate[]>;
  recordOcrResult(id: string, input: RecordOcrResultInput): Promise<RecordedOcrResult | null>;
  requestFrames(ids: string[]): Promise<number>;
  resetInterruptedFrameRequests(staleBefore: Date): Promise<number>;
  listFrameRequests(limit: number): Promise<FrameRequest[]>;
  claimFrameRequests(ids: string[]): Promise<ClaimedFrameRequest[]>;
  /** Extends the lease on claimed rows so a live worker is not mistaken for a crashed one. */
  renewFrameRequests(ids: string[], frameAttemptId: string): Promise<number>;
  /** Returns claimed rows to the queue when a run stops before processing them. */
  releaseFrameRequests(ids: string[], frameAttemptId: string): Promise<number>;
  completeFrame(id: string, input: CompleteFrameInput): Promise<boolean>;
  failFrame(id: string, frameAttemptId: string, message: string): Promise<boolean>;
  deleteMany(ids: string[]): Promise<Array<{ jobId: string; objectKey: string }>>;
  createDeletionJobs(objectKeys: string[]): Promise<void>;
  completeDeletionJobs(ids: string[]): Promise<void>;
  failDeletionJob(id: string, message: string): Promise<void>;
}

export type UpdateCapture = Partial<{
  status: CaptureStatus;
  textContent: string | null;
  contextText: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
  captureSessionId: string | null;
  contextSource: ContextSource | null;
  ocrStatus: OcrStatus;
  subtitleStartMs: number;
  subtitleEndMs: number;
}>;

const captureSelection = {
  id: captures.id,
  kind: captures.kind,
  textContent: captures.textContent,
  frameStatus: captures.frameStatus,
  frameRequestedAt: captures.frameRequestedAt,
  frameAttemptedAt: captures.frameAttemptedAt,
  frameError: captures.frameError,
  subtitleStartMs: captures.subtitleStartMs,
  subtitleEndMs: captures.subtitleEndMs,
  status: captures.status,
  objectKey: captures.objectKey,
  originalFilename: captures.originalFilename,
  mimeType: captures.mimeType,
  byteSize: captures.byteSize,
  width: captures.width,
  height: captures.height,
  pdfPageNumber: captures.pdfPageNumber,
  pdfPageCount: captures.pdfPageCount,
  pdfDocumentName: captures.pdfDocumentName,
  pdfPageText: captures.pdfPageText,
  pdfTextSpans: captures.pdfTextSpans,
  mediaVersion: captures.mediaVersion,
  contentHash: captures.contentHash,
  contextText: captures.contextText,
  contextSource: captures.contextSource,
  ocrStatus: captures.ocrStatus,
  ocrText: captures.ocrText,
  ocrConfidence: captures.ocrConfidence,
  ocrWeakWords: captures.ocrWeakWords,
  ocrAttemptedAt: captures.ocrAttemptedAt,
  translation: captures.translation,
  personalNote: captures.personalNote,
  sourceType: sql<string | null>`coalesce(${captures.sourceType}, ${captureSessions.sourceType})`,
  sourceTitle: sql<string | null>`coalesce(${captures.sourceTitle}, ${captureSessions.sourceTitle})`,
  sourceDetail: sql<string | null>`coalesce(${captures.sourceDetail}, ${captureSessions.sourceDetail})`,
  sourceUrl: sql<string | null>`coalesce(${captures.sourceUrl}, ${captureSessions.sourceUrl})`,
  encounteredAt: sql<Date | null>`coalesce(${captures.encounteredAt}, ${captureSessions.encounteredAt})`,
  captureSessionId: captures.captureSessionId,
  sessionName: captureSessions.name,
  // Truncated to milliseconds so the value round-trips exactly through the
  // base64url cursor, which only carries millisecond ISO timestamps. Without
  // this, PostgreSQL microsecond precision makes the next page overlap rows.
  batchCreatedAt: sql<Date | null>`date_trunc('milliseconds', ${captureUploadBatches.createdAt})`,
  uploadBatchId: captures.uploadBatchId,
  batchPosition: captures.batchPosition,
  sourceTypeOverride: captures.sourceType,
  sourceTitleOverride: captures.sourceTitle,
  sourceDetailOverride: captures.sourceDetail,
  sourceUrlOverride: captures.sourceUrl,
  encounteredAtOverride: captures.encounteredAt,
  uploadedAt: captures.uploadedAt,
  curatedAt: captures.curatedAt,
  updatedAt: captures.updatedAt,
  frameCount: sql<number>`(select count(*)::int from ${captureMedia} where ${captureMedia.captureId} = ${captures.id})`,
  // A selection merge only accepts contiguous cues from one import, so the
  // client needs to know which video each visible frame came from.
  videoImportId: sql<string | null>`(select ${videoCues.videoImportId} from ${videoCues} where ${videoCues.id} = ${captures.id})`,
  videoCuePosition: sql<number | null>`(select ${videoCues.position} from ${videoCues} where ${videoCues.id} = ${captures.id})`,
  playableInEmbed: sql<boolean | null>`(select ${videoImports.playableInEmbed} from ${videoCues} inner join ${videoImports} on ${videoImports.id} = ${videoCues.videoImportId} where ${videoCues.id} = ${captures.id})`,
};

const frameRequestSelection = {
  id: captures.id,
  sourceUrl: captures.sourceUrl,
  sourceTitle: captures.sourceTitle,
  sourceDetail: captures.sourceDetail,
  contextText: captures.contextText,
  subtitleStartMs: captures.subtitleStartMs,
  subtitleEndMs: captures.subtitleEndMs,
  // YouTube moments share their id with the video cue, so this finds the
  // quality chosen when the import was queued.
  videoHeight: sql<number | null>`(select ${videoImports.videoHeight} from ${videoCues} inner join ${videoImports} on ${videoImports.id} = ${videoCues.videoImportId} where ${videoCues.id} = ${captures.id})`,
  frameRequestedAt: captures.frameRequestedAt,
  frameAttemptId: captures.frameAttemptId,
};

const claimedFrameRequestSelection = {
  ...frameRequestSelection,
  // claimFrameRequests always writes this column before returning the row.
  frameAttemptId: sql<string>`${captures.frameAttemptId}`,
};

export class DrizzleCaptureRepository implements CaptureRepository {
  constructor(private readonly db: Database) {}

  async create(input: NewCapture): Promise<CaptureRecord> {
    const { mediaVersion, kind, textContent, ...rest } = input;
    const [capture] = await this.db
      .insert(captures)
      .values({ ...rest, kind: kind ?? "image", textContent: textContent ?? null, mediaVersion: mediaVersion ?? 1, ocrStatus: kind === "image" || kind === undefined ? (rest.pdfPageNumber != null ? "skipped" : "pending") : "not_applicable" })
      .returning({
        id: captures.id,
        kind: captures.kind,
        textContent: captures.textContent,
        status: captures.status,
        objectKey: captures.objectKey,
        originalFilename: captures.originalFilename,
        mimeType: captures.mimeType,
        byteSize: captures.byteSize,
        width: captures.width,
        height: captures.height,
        pdfPageNumber: captures.pdfPageNumber,
        pdfPageCount: captures.pdfPageCount,
        pdfDocumentName: captures.pdfDocumentName,
        pdfPageText: captures.pdfPageText,
        pdfTextSpans: captures.pdfTextSpans,
        mediaVersion: captures.mediaVersion,
        contentHash: captures.contentHash,
        uploadedAt: captures.uploadedAt,
        updatedAt: captures.updatedAt,
      });

    if (!capture) {
      throw new Error("Capture insert did not return the created record.");
    }
    if (capture.kind === "image" && (!capture.objectKey || !capture.contentHash)) {
      throw new Error("Capture insert did not return the created record.");
    }
    return { ...capture, kind: capture.kind, textContent: capture.textContent };
  }

  async createTextBatch(input: CreateTextBatchInput): Promise<CreateTextBatchResult> {
    if (input.chunks.length === 0) return { captures: [], createdCount: 0 };
    const expectedCount = Math.max(...input.chunks.map((chunk) => chunk.position)) + 1;
    // Keep the reading order stable under every sort, not only the batch-aware
    // default. The batch groups the cards; positions separate their times.
    const baseUploadedAt = Date.now() - expectedCount;

    return this.db.transaction(async (tx) => {
      // A retry may arrive after the first request committed. Reusing the
      // client's batch id keeps the cards in one story instead of splitting
      // them across two batches, but only when the cards still match. A batch
      // that already exists must never accept new cards: that would mix two
      // different pages into one story.
      const [batch] = await tx
        .insert(captureUploadBatches)
        .values({
          id: input.batchId,
          captureSessionId: input.captureSessionId,
          expectedCount,
        })
        .onConflictDoNothing()
        .returning({ id: captureUploadBatches.id });

      const inserted = batch
        ? await tx
            .insert(captures)
            .values(input.chunks.map((chunk) => ({
              id: chunk.id,
              captureSessionId: input.captureSessionId,
              uploadBatchId: input.batchId,
              batchPosition: chunk.position,
              kind: "text" as const,
              textContent: chunk.textContent,
              objectKey: null,
              originalFilename: null,
              mimeType: null,
              byteSize: null,
              width: null,
              height: null,
              mediaVersion: 1,
              contentHash: null,
              ocrStatus: "not_applicable" as const,
              sourceType: input.sourceType ?? null,
              sourceTitle: input.sourceTitle ?? null,
              sourceUrl: input.sourceUrl ?? null,
              uploadedAt: new Date(baseUploadedAt + chunk.position),
            })))
            .onConflictDoNothing()
            .returning({ id: captures.id })
        : [];

      // Returning every card in the batch lets the caller detect a retry that
      // dropped, added, or edited cards instead of treating it as a success.
      const records = await tx
        .select(captureSelection)
        .from(captures)
        .leftJoin(captureSessions, eq(captures.captureSessionId, captureSessions.id))
        .leftJoin(captureUploadBatches, eq(captures.uploadBatchId, captureUploadBatches.id))
        .where(eq(captures.uploadBatchId, input.batchId))
        .orderBy(captures.batchPosition);
      const ordered = records.map(toCaptureWithOverrides);

      return { captures: ordered, createdCount: inserted.length };
    });
  }

  async createImageIfAbsent(input: NewCapture & { contentHash: string }): Promise<CaptureRecord | null> {
    const { mediaVersion, kind, textContent, ...rest } = input;
    const [capture] = await this.db
      .insert(captures)
      .values({ ...rest, kind: kind ?? "image", textContent: textContent ?? null, mediaVersion: mediaVersion ?? 1, ocrStatus: kind === "image" || kind === undefined ? (rest.pdfPageNumber != null ? "skipped" : "pending") : "not_applicable" })
      .onConflictDoNothing({ target: captures.contentHash })
      .returning({
        id: captures.id,
        kind: captures.kind,
        textContent: captures.textContent,
        status: captures.status,
        objectKey: captures.objectKey,
        originalFilename: captures.originalFilename,
        mimeType: captures.mimeType,
        byteSize: captures.byteSize,
        width: captures.width,
        height: captures.height,
        pdfPageNumber: captures.pdfPageNumber,
        pdfPageCount: captures.pdfPageCount,
        pdfDocumentName: captures.pdfDocumentName,
        pdfPageText: captures.pdfPageText,
        pdfTextSpans: captures.pdfTextSpans,
        mediaVersion: captures.mediaVersion,
        contentHash: captures.contentHash,
        uploadedAt: captures.uploadedAt,
        updatedAt: captures.updatedAt,
      });
    if (!capture) return null;
    if (capture.kind !== "image" || !capture.objectKey || !capture.contentHash) {
      throw new Error("Capture insert did not return the created image record.");
    }
    return { ...capture, kind: capture.kind, textContent: capture.textContent };
  }

  async findByContentHash(contentHash: string): Promise<DuplicateCapture | null> {
    const [record] = await this.db
      .select({
        id: captures.id,
        status: captures.status,
        mimeType: captures.mimeType,
        byteSize: captures.byteSize,
        width: captures.width,
        height: captures.height,
        uploadedAt: captures.uploadedAt,
      })
      .from(captures)
      .where(eq(captures.contentHash, contentHash))
      .limit(1);
    return record ?? null;
  }

  async findPdfPageByContentHash(input: PdfPageDuplicateLookup): Promise<DuplicateCapture | null> {
    const [record] = await this.db
      .select({
        id: captures.id,
        status: captures.status,
        mimeType: captures.mimeType,
        byteSize: captures.byteSize,
        width: captures.width,
        height: captures.height,
        uploadedAt: captures.uploadedAt,
      })
      .from(captures)
      .where(and(
        eq(captures.contentHash, input.contentHash),
        eq(captures.pdfDocumentName, input.documentName),
        eq(captures.pdfPageNumber, input.pageNumber),
        eq(captures.pdfPageCount, input.pageCount),
      ))
      .limit(1);
    return record ?? null;
  }

  async list(input: ListCapturesInput): Promise<CaptureWithCuration[]> {
    // Same truncation as the selection above: cursor comparisons must use the
    // exact values the cursor carries, otherwise pages overlap or skip rows.
    const batchCreatedAtMs = sql<Date | null>`date_trunc('milliseconds', ${captureUploadBatches.createdAt})`;
    const batchPositionOrFirst = sql<number>`coalesce(${captures.batchPosition}, -1)`;
    // Inbox default groups a share/upload set by its batch time so the story
    // order (position asc) survives the upload finishing order. Loose captures
    // join by their own upload time. Timestamps are truncated to milliseconds
    // on both sides so cursor values round-trip exactly; the batch id keeps
    // same-millisecond batches from interleaving.
    const uploadedAtMs = sql<Date>`date_trunc('milliseconds', ${captures.uploadedAt})`;
    const groupTime = sql<Date>`coalesce(${batchCreatedAtMs}, ${uploadedAtMs})`;
    const sort = input.sort ?? "default";
    const seed = input.seed;
    const randomKey = seed !== undefined ? sql<string>`md5(${seed} || ${captures.id})` : undefined;
    const cursorRandomKey = seed !== undefined && input.cursor ? sql<string>`md5(${seed} || ${input.cursor.id})` : undefined;
    const cursorCondition = (() => {
      if (!input.cursor) return undefined;
      const cursor = input.cursor;
      if (sort === "random") {
        if (!seed || !cursorRandomKey || !randomKey) return undefined;
        return or(
          sql`${randomKey} > ${cursorRandomKey}`,
          and(sql`${randomKey} = ${cursorRandomKey}`, gt(captures.id, cursor.id)),
        );
      }
      if (!input.captureSessionId && sort === "default") {
        const cursorGroupTime = cursor.batchCreatedAt ?? cursor.uploadedAt;
        const cursorBatchId = cursor.uploadBatchId ?? null;
        const cursorPosition = cursor.batchPosition ?? -1;
        const sameGroup = sql`${groupTime} = ${cursorGroupTime}`;
        const sameBatch = cursorBatchId === null
          ? isNull(captures.uploadBatchId)
          : eq(captures.uploadBatchId, cursorBatchId);
        const afterBatch = cursorBatchId === null
          // Loose captures sort last within their group time, so nothing
          // follows a loose cursor inside the same group.
          ? sql`false`
          : or(gt(captures.uploadBatchId, cursorBatchId), isNull(captures.uploadBatchId));
        return or(
          sql`${groupTime} < ${cursorGroupTime}`,
          and(sameGroup, afterBatch),
          and(sameGroup, sameBatch, sql`${batchPositionOrFirst} > ${cursorPosition}`),
          and(sameGroup, sameBatch, sql`${batchPositionOrFirst} = ${cursorPosition}`, sql`${uploadedAtMs} < ${cursor.uploadedAt}`),
          and(sameGroup, sameBatch, sql`${batchPositionOrFirst} = ${cursorPosition}`, sql`${uploadedAtMs} = ${cursor.uploadedAt}`, lt(captures.id, cursor.id)),
        );
      }
      if (input.captureSessionId) {
        if (sort === "newest") {
          // Session newest: loose captures first (upload time desc), then batch
          // captures (batch time desc, position desc). Reverse of the default.
          if (cursor.batchCreatedAt !== undefined) {
            const position = cursor.batchPosition ?? -1;
            return or(
              sql`${batchCreatedAtMs} < ${cursor.batchCreatedAt}`,
              and(sql`${batchCreatedAtMs} = ${cursor.batchCreatedAt}`, sql`${batchPositionOrFirst} < ${position}`),
              and(sql`${batchCreatedAtMs} = ${cursor.batchCreatedAt}`, sql`${batchPositionOrFirst} = ${position}`, sql`${captures.id} < ${cursor.id}`),
            );
          }
          return or(
            and(
              isNull(captureUploadBatches.createdAt),
              or(
                sql`${uploadedAtMs} < ${cursor.uploadedAt}`,
                and(sql`${uploadedAtMs} = ${cursor.uploadedAt}`, lt(captures.id, cursor.id)),
              ),
            ),
            isNotNull(captureUploadBatches.createdAt),
          );
        }
        // Session default/oldest: batch captures first (batch time, position,
        // id), then manually moved captures without a batch (upload time, id).
        if (cursor.batchCreatedAt !== undefined) {
          const position = cursor.batchPosition ?? -1;
          return or(
            sql`${batchCreatedAtMs} > ${cursor.batchCreatedAt}`,
            and(sql`${batchCreatedAtMs} = ${cursor.batchCreatedAt}`, sql`${batchPositionOrFirst} > ${position}`),
            and(sql`${batchCreatedAtMs} = ${cursor.batchCreatedAt}`, sql`${batchPositionOrFirst} = ${position}`, sql`${captures.id} > ${cursor.id}`),
            isNull(captureUploadBatches.createdAt),
          );
        }
        return and(
          isNull(captureUploadBatches.createdAt),
          or(
            sql`${uploadedAtMs} > ${cursor.uploadedAt}`,
            and(sql`${uploadedAtMs} = ${cursor.uploadedAt}`, sql`${captures.id} > ${cursor.id}`),
          ),
        );
      }
      if (sort === "oldest") {
        // Truncated to milliseconds like the default sort so cursor values
        // round-trip exactly; PostgreSQL microsecond precision would otherwise
        // skip or repeat rows at same-millisecond boundaries.
        return or(
          sql`${uploadedAtMs} > ${cursor.uploadedAt}`,
          and(sql`${uploadedAtMs} = ${cursor.uploadedAt}`, gt(captures.id, cursor.id)),
        );
      }
      return or(
        sql`${uploadedAtMs} < ${cursor.uploadedAt}`,
        and(sql`${uploadedAtMs} = ${cursor.uploadedAt}`, lt(captures.id, cursor.id)),
      );
    })();

    const orderBy = (() => {
      if (sort === "random" && randomKey) return [sql`${randomKey} ASC`, asc(captures.id)];
      if (!input.captureSessionId && sort === "default") {
        return [sql`${groupTime} DESC`, sql`${captures.uploadBatchId} ASC NULLS LAST`, sql`${batchPositionOrFirst} ASC`, sql`${uploadedAtMs} DESC`, desc(captures.id)];
      }
      if (input.captureSessionId) {
        if (sort === "newest") {
          return [sql`${batchCreatedAtMs} DESC NULLS FIRST`, sql`${batchPositionOrFirst} DESC`, sql`${uploadedAtMs} DESC`, desc(captures.id)];
        }
        // Batch captures first (batch time, position), then manually moved
        // captures without a batch (upload time). The id tie-breaker keeps
        // every page boundary deterministic. Upload times are truncated to
        // milliseconds so cursor values round-trip exactly.
        return [sql`${batchCreatedAtMs} ASC NULLS LAST`, sql`${batchPositionOrFirst} ASC`, sql`${uploadedAtMs} ASC`, asc(captures.id)];
      }
      if (sort === "oldest") return [sql`${uploadedAtMs} ASC`, asc(captures.id)];
      return [sql`${uploadedAtMs} DESC`, desc(captures.id)];
    })();

    const records = await this.db
      .select(captureSelection)
      .from(captures)
      .leftJoin(captureSessions, eq(captures.captureSessionId, captureSessions.id))
      .leftJoin(captureUploadBatches, eq(captures.uploadBatchId, captureUploadBatches.id))
      .where(and(
        input.status ? eq(captures.status, input.status) : input.statuses ? inArray(captures.status, input.statuses) : undefined,
        input.hasEncounters ? sql`exists (select 1 from ${encounters} where ${encounters.captureId} = ${captures.id})` : undefined,
        contextSearchCondition(input.query),
        input.captureSessionId === null
          ? isNull(captures.captureSessionId)
          : input.captureSessionId
            ? eq(captures.captureSessionId, input.captureSessionId)
            : undefined,
        cursorCondition,
      ))
      .orderBy(...orderBy)
      .limit(input.limit);
    return records.map(toCaptureWithOverrides);
  }

  async findById(id: string): Promise<CaptureWithCuration | null> {
    const [record] = await this.db
      .select(captureSelection)
      .from(captures)
      .leftJoin(captureSessions, eq(captures.captureSessionId, captureSessions.id))
      .leftJoin(captureUploadBatches, eq(captures.uploadBatchId, captureUploadBatches.id))
      .where(eq(captures.id, id))
      .limit(1);
    return record ? toCaptureWithOverrides(record) : null;
  }

  async listThreadItems(captureId: string): Promise<CaptureThreadItemRecord[]> {
    return this.db
      .select()
      .from(captureThreadItems)
      .where(eq(captureThreadItems.captureId, captureId))
      .orderBy(asc(captureThreadItems.position), asc(captureThreadItems.id));
  }

  async findThreadItem(captureId: string, itemId: string): Promise<CaptureThreadItemRecord | null> {
    const [record] = await this.db
      .select()
      .from(captureThreadItems)
      .where(and(eq(captureThreadItems.captureId, captureId), eq(captureThreadItems.id, itemId)))
      .limit(1);
    return record ?? null;
  }

  async saveThreadItems(captureId: string, items: SaveThreadItemInput[]): Promise<CaptureThreadItemRecord[] | null> {
    return this.db.transaction(async (tx) => {
      const [capture] = await tx
        .select({ id: captures.id })
        .from(captures)
        .where(eq(captures.id, captureId))
        .for("update")
        .limit(1);
      if (!capture) return null;
      const existing = await tx
        .select({ id: captureThreadItems.id })
        .from(captureThreadItems)
        .where(eq(captureThreadItems.captureId, captureId));
      const existingIds = new Set(existing.map((item) => item.id));
      const retainedIds = items.flatMap((item) => (item.id && existingIds.has(item.id) ? [item.id] : []));
      const retainedSet = new Set(retainedIds);
      const removedIds = existing.map((item) => item.id).filter((id) => !retainedSet.has(id));
      if (removedIds.length > 0) {
        await tx.delete(captureThreadItems).where(inArray(captureThreadItems.id, removedIds));
      }
      // Park surviving rows outside the final 1..N range so swapping or
      // reordering paragraphs never trips the (capture_id, position) unique key.
      for (const [index, id] of retainedIds.entries()) {
        await tx
          .update(captureThreadItems)
          .set({ position: 1_000_000 + index })
          .where(eq(captureThreadItems.id, id));
      }
      const now = new Date();
      for (const [index, item] of items.entries()) {
        const position = index + 1;
        const offsets = {
          startOffset: item.startOffset ?? null,
          endOffset: item.endOffset ?? null,
        };
        if (item.id && existingIds.has(item.id)) {
          await tx
            .update(captureThreadItems)
            .set({
              position,
              text: item.text,
              ...(item.translation === undefined ? {} : { translation: item.translation }),
              ...offsets,
              updatedAt: now,
            })
            .where(eq(captureThreadItems.id, item.id));
        } else {
          await tx.insert(captureThreadItems).values({
            id: crypto.randomUUID(),
            captureId,
            position,
            text: item.text,
            translation: item.translation ?? null,
            ...offsets,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      await tx.update(captures).set({ updatedAt: now }).where(eq(captures.id, captureId));
      return tx
        .select()
        .from(captureThreadItems)
        .where(eq(captureThreadItems.captureId, captureId))
        .orderBy(asc(captureThreadItems.position), asc(captureThreadItems.id));
    });
  }

  async deleteThreadItem(captureId: string, itemId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(captureThreadItems)
        .where(and(eq(captureThreadItems.captureId, captureId), eq(captureThreadItems.id, itemId)))
        .returning({ id: captureThreadItems.id });
      if (deleted.length === 0) return false;
      const remaining = await tx
        .select({ id: captureThreadItems.id })
        .from(captureThreadItems)
        .where(eq(captureThreadItems.captureId, captureId))
        .orderBy(asc(captureThreadItems.position), asc(captureThreadItems.id));
      for (const [index, row] of remaining.entries()) {
        await tx
          .update(captureThreadItems)
          .set({ position: 1_000_000 + index })
          .where(eq(captureThreadItems.id, row.id));
      }
      const now = new Date();
      for (const [index, row] of remaining.entries()) {
        await tx
          .update(captureThreadItems)
          .set({ position: index + 1, updatedAt: now })
          .where(eq(captureThreadItems.id, row.id));
      }
      await tx.update(captures).set({ updatedAt: now }).where(eq(captures.id, captureId));
      return true;
    });
  }

  async findSubtitleContext(captureId: string, limit = DEFAULT_SUBTITLE_CONTEXT_LIMIT): Promise<SubtitleContext | null> {
    const cueLimit = Math.min(MAX_SUBTITLE_CONTEXT_LIMIT, Math.max(0, Math.floor(limit)));
    const [videoCue] = await this.db
      .select({
        id: videoCues.id,
        videoImportId: videoCues.videoImportId,
        position: videoCues.position,
        startMs: videoCues.startMs,
        endMs: videoCues.endMs,
        text: videoCues.text,
        kind: captures.kind,
      })
      .from(videoCues)
      .innerJoin(captures, eq(captures.id, videoCues.id))
      .where(eq(videoCues.id, captureId))
      .limit(1);

    if (videoCue) {
      const cueColumns = {
        id: videoCues.id,
        position: videoCues.position,
        startMs: videoCues.startMs,
        endMs: videoCues.endMs,
        text: videoCues.text,
        kind: captures.kind,
      };
      const [previous, next] = await Promise.all([
        this.db
          .select(cueColumns)
          .from(videoCues)
          .innerJoin(captures, eq(captures.id, videoCues.id))
          .where(and(
            eq(videoCues.videoImportId, videoCue.videoImportId),
            lt(videoCues.position, videoCue.position),
            sql`not exists (select 1 from ${captureMedia} where ${captureMedia.sourceCaptureId} = ${videoCues.id})`,
          ))
          .orderBy(desc(videoCues.position))
          .limit(cueLimit),
        this.db
          .select(cueColumns)
          .from(videoCues)
          .innerJoin(captures, eq(captures.id, videoCues.id))
          .where(and(
            eq(videoCues.videoImportId, videoCue.videoImportId),
            gt(videoCues.position, videoCue.position),
            sql`not exists (select 1 from ${captureMedia} where ${captureMedia.sourceCaptureId} = ${videoCues.id})`,
          ))
          .orderBy(asc(videoCues.position))
          .limit(cueLimit),
      ]);
      return {
        source: "video",
        current: { id: videoCue.id, position: videoCue.position, startMs: videoCue.startMs, endMs: videoCue.endMs, text: videoCue.text, kind: videoCue.kind },
        previous,
        next,
      };
    }

    const [subtitleCue] = await this.db
      .select({
        id: subtitleCues.id,
        subtitleImportId: subtitleCues.subtitleImportId,
        position: subtitleCues.position,
        startMs: subtitleCues.startMs,
        endMs: subtitleCues.endMs,
        text: subtitleCues.text,
        kind: captures.kind,
      })
      .from(subtitleCues)
      .innerJoin(captures, eq(captures.id, subtitleCues.id))
      .where(eq(subtitleCues.id, captureId))
      .limit(1);

    if (!subtitleCue) return null;

    const cueColumns = {
      id: subtitleCues.id,
      position: subtitleCues.position,
      startMs: subtitleCues.startMs,
      endMs: subtitleCues.endMs,
      text: subtitleCues.text,
      kind: captures.kind,
    };
    const [previous, next] = await Promise.all([
      this.db
        .select(cueColumns)
        .from(subtitleCues)
        .innerJoin(captures, eq(captures.id, subtitleCues.id))
        .where(and(
          eq(subtitleCues.subtitleImportId, subtitleCue.subtitleImportId),
          lt(subtitleCues.position, subtitleCue.position),
        ))
        .orderBy(desc(subtitleCues.position))
        .limit(cueLimit),
      this.db
        .select(cueColumns)
        .from(subtitleCues)
        .innerJoin(captures, eq(captures.id, subtitleCues.id))
        .where(and(
          eq(subtitleCues.subtitleImportId, subtitleCue.subtitleImportId),
          gt(subtitleCues.position, subtitleCue.position),
        ))
        .orderBy(asc(subtitleCues.position))
        .limit(cueLimit),
    ]);
    return {
      source: "subtitle",
      current: { id: subtitleCue.id, position: subtitleCue.position, startMs: subtitleCue.startMs, endMs: subtitleCue.endMs, text: subtitleCue.text, kind: subtitleCue.kind },
      previous,
      next,
    };
  }

  async findVideoCue(captureId: string): Promise<VideoCueFrame | null> {
    const [cue] = await this.db
      .select({
        id: videoCues.id,
        videoImportId: videoCues.videoImportId,
        position: videoCues.position,
        startMs: videoCues.startMs,
        endMs: videoCues.endMs,
        text: videoCues.text,
        kind: captures.kind,
      })
      .from(videoCues)
      .innerJoin(captures, eq(captures.id, videoCues.id))
      .where(eq(videoCues.id, captureId))
      .limit(1);
    return cue ?? null;
  }

  async listFrames(captureId: string): Promise<CaptureFrameRecord[]> {
    return this.db
      .select({
        id: captureMedia.id,
        isPrimary: captureMedia.isPrimary,
        sourceCaptureId: captureMedia.sourceCaptureId,
        objectKey: captureMedia.objectKey,
        originalFilename: captureMedia.originalFilename,
        mimeType: captureMedia.mimeType,
        byteSize: captureMedia.byteSize,
        width: captureMedia.width,
        height: captureMedia.height,
        mediaVersion: captureMedia.mediaVersion,
        subtitleStartMs: captureMedia.subtitleStartMs,
        subtitleEndMs: captureMedia.subtitleEndMs,
        contextText: captureMedia.contextText,
        sourceUrl: captureMedia.sourceUrl,
      })
      .from(captureMedia)
      .where(eq(captureMedia.captureId, captureId))
      .orderBy(sql`${captureMedia.subtitleStartMs} asc nulls last`, asc(captureMedia.id));
  }

  async listFramesByCaptureIds(captureIds: string[]): Promise<Map<string, CaptureFrameRecord[]>> {
    const grouped = new Map<string, CaptureFrameRecord[]>();
    if (captureIds.length === 0) return grouped;
    const rows = await this.db
      .select({
        captureId: captureMedia.captureId,
        id: captureMedia.id,
        isPrimary: captureMedia.isPrimary,
        sourceCaptureId: captureMedia.sourceCaptureId,
        objectKey: captureMedia.objectKey,
        originalFilename: captureMedia.originalFilename,
        mimeType: captureMedia.mimeType,
        byteSize: captureMedia.byteSize,
        width: captureMedia.width,
        height: captureMedia.height,
        mediaVersion: captureMedia.mediaVersion,
        subtitleStartMs: captureMedia.subtitleStartMs,
        subtitleEndMs: captureMedia.subtitleEndMs,
        contextText: captureMedia.contextText,
        sourceUrl: captureMedia.sourceUrl,
      })
      .from(captureMedia)
      .where(inArray(captureMedia.captureId, captureIds))
      .orderBy(
        asc(captureMedia.captureId),
        sql`${captureMedia.subtitleStartMs} asc nulls last`,
        asc(captureMedia.id),
      );
    for (const { captureId, ...frame } of rows) {
      const frames = grouped.get(captureId);
      if (frames) frames.push(frame);
      else grouped.set(captureId, [frame]);
    }
    return grouped;
  }

  async findFrame(captureId: string, frameId: string): Promise<CaptureFrameRecord | null> {
    const [frame] = await this.db
      .select({
        id: captureMedia.id,
        isPrimary: captureMedia.isPrimary,
        sourceCaptureId: captureMedia.sourceCaptureId,
        objectKey: captureMedia.objectKey,
        originalFilename: captureMedia.originalFilename,
        mimeType: captureMedia.mimeType,
        byteSize: captureMedia.byteSize,
        width: captureMedia.width,
        height: captureMedia.height,
        mediaVersion: captureMedia.mediaVersion,
        subtitleStartMs: captureMedia.subtitleStartMs,
        subtitleEndMs: captureMedia.subtitleEndMs,
        contextText: captureMedia.contextText,
        sourceUrl: captureMedia.sourceUrl,
      })
      .from(captureMedia)
      .where(and(eq(captureMedia.captureId, captureId), eq(captureMedia.id, frameId)))
      .limit(1);
    return frame ?? null;
  }

  async mergeFrames(input: MergeFramesInput): Promise<MergedFrames | null> {
    return this.db.transaction(async (tx) => {
      const ids = [input.targetId, ...input.sourceIds];
      const rows = await tx
        .select()
        .from(captures)
        .where(inArray(captures.id, ids))
        .for("update");
      if (rows.length !== ids.length) return null;
      const target = rows.find((row) => row.id === input.targetId);
      if (!target || (target.kind !== "image" && target.kind !== "moment")) return null;
      const byId = new Map(rows.map((row) => [row.id, row]));
      const sources = input.sourceIds.map((id) => byId.get(id));
      if (sources.some((source) => !source || source.kind !== target.kind)) return null;
      const sourceRows = sources.filter((source): source is (typeof rows)[number] => source !== undefined);
      if (sourceRows.length !== input.sourceIds.length) return null;

      // A merge is all-image or all-moment. Image frames carry media; moments
      // carry only their cue metadata until a still is generated later.
      const allFrames = [target, ...sourceRows];
      const hasCompleteMedia = allFrames.every((frame) =>
        frame.objectKey !== null && frame.mimeType !== null && frame.byteSize !== null
      );
      const hasNoMedia = allFrames.every((frame) =>
        frame.objectKey === null && frame.mimeType === null && frame.byteSize === null
      );
      if (target.kind === "image" ? !hasCompleteMedia : !hasNoMedia) return null;

      // One merge per target keeps the reverse operation unambiguous. Split
      // first before folding another frame into an existing carousel.
      const [existingTargetFrame] = await tx
        .select({ id: captureMedia.id })
        .from(captureMedia)
        .where(eq(captureMedia.captureId, input.targetId))
        .limit(1);
      if (existingTargetFrame) return null;
      const existingSourceFrames = await tx
        .select({ id: captureMedia.id })
        .from(captureMedia)
        .where(inArray(captureMedia.sourceCaptureId, input.sourceIds))
        .limit(1);
      if (existingSourceFrames.length > 0) return null;

      const primaryFrameId = crypto.randomUUID();
      await tx.insert(captureMedia).values({
        id: primaryFrameId,
        captureId: target.id,
        sourceCaptureId: target.id,
        isPrimary: true,
        objectKey: target.objectKey,
        originalFilename: target.originalFilename,
        mimeType: target.mimeType,
        byteSize: target.byteSize,
        width: target.width,
        height: target.height,
        mediaVersion: target.mediaVersion,
        subtitleStartMs: target.subtitleStartMs,
        subtitleEndMs: target.subtitleEndMs,
        contextText: target.contextText,
        sourceUrl: target.sourceUrl,
      });

      const frameRows = sourceRows.map((source) => ({
        id: crypto.randomUUID(),
        captureId: target.id,
        sourceCaptureId: source.id,
        isPrimary: false,
        objectKey: source.objectKey,
        originalFilename: source.originalFilename,
        mimeType: source.mimeType,
        byteSize: source.byteSize,
        width: source.width,
        height: source.height,
        mediaVersion: source.mediaVersion,
        subtitleStartMs: source.subtitleStartMs,
        subtitleEndMs: source.subtitleEndMs,
        contextText: source.contextText,
        sourceUrl: source.sourceUrl,
      }));
      await tx.insert(captureMedia).values(frameRows);

      const movedEncounterRows = await tx
        .update(encounters)
        .set({
          captureId: target.id,
          captureMediaId: sql`case ${encounters.captureId} ${sql.join(
            sourceRows.map((source, index) => sql`when ${source.id} then ${frameRows[index]!.id}::uuid`),
            sql` `,
          )} end`,
        })
        .where(inArray(encounters.captureId, input.sourceIds))
        .returning({ id: encounters.id });

      const snapshot: CaptureMergeSnapshotData = {
        target: toCaptureMergeSnapshot(target),
        sources: sourceRows.map((source) => toCaptureMergeSnapshot(source)),
      };
      await tx.insert(captureMergeSnapshots).values({
        id: crypto.randomUUID(),
        captureId: target.id,
        data: snapshot,
      });

      await tx
        .update(captures)
        .set({
          status: input.status,
          subtitleStartMs: input.subtitleStartMs,
          subtitleEndMs: input.subtitleEndMs,
          contextText: input.contextText,
          contextSource: input.contextSource,
          translation: input.translation,
          personalNote: input.personalNote,
          sourceUrl: input.sourceUrl,
          updatedAt: new Date(),
        })
        .where(eq(captures.id, target.id));

      await tx.delete(captures).where(inArray(captures.id, input.sourceIds));
      return {
        targetId: target.id,
        frameCount: frameRows.length + 1,
        movedEncounterCount: movedEncounterRows.length,
      };
    });
  }

  async splitFrames(captureId: string): Promise<{ restoredFrameCount: number } | null> {
    return this.db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(captures)
        .where(eq(captures.id, captureId))
        .for("update")
        .limit(1);
      if (!target) return null;
      const [snapshotRow] = await tx
        .select({ data: captureMergeSnapshots.data })
        .from(captureMergeSnapshots)
        .where(eq(captureMergeSnapshots.captureId, captureId))
        .for("update")
        .limit(1);
      if (!snapshotRow) return null;
      const frames = await tx
        .select()
        .from(captureMedia)
        .where(eq(captureMedia.captureId, captureId))
        .for("update");
      if (frames.length === 0) return null;

      // Captures must exist before encounters can point at them again.
      const sourceSnapshots = snapshotRow.data.sources;
      if (sourceSnapshots.length > 0) {
        await tx.insert(captures).values(sourceSnapshots.map(fromCaptureMergeSnapshot));
      }
      for (const frame of frames) {
        await tx
          .update(encounters)
          .set({ captureId: frame.sourceCaptureId, captureMediaId: null })
          .where(eq(encounters.captureMediaId, frame.id));
      }

      const original = snapshotRow.data.target;
      if (original.kind === "moment") {
        // A moment may have been turned into an image by a still generated
        // after the merge. Restore the timestamp-only shape and drop the
        // generated object so it cannot become an orphan.
        const orphanKeys = [...new Set(
          [target.objectKey, ...frames.map((frame) => frame.objectKey)]
            .filter((objectKey): objectKey is string => Boolean(objectKey)),
        )];
        if (orphanKeys.length > 0) {
          await tx.insert(mediaDeletionJobs).values(
            orphanKeys.map((objectKey) => ({ id: crypto.randomUUID(), objectKey })),
          );
        }
        await tx
          .update(captures)
          .set({
            status: original.status,
            kind: original.kind,
            frameStatus: original.frameStatus,
            frameRequestedAt: original.frameRequestedAt ? new Date(original.frameRequestedAt) : null,
            frameAttemptedAt: original.frameAttemptedAt ? new Date(original.frameAttemptedAt) : null,
            frameAttemptId: null,
            frameError: original.frameError,
            textContent: original.textContent,
            subtitleStartMs: original.subtitleStartMs,
            subtitleEndMs: original.subtitleEndMs,
            objectKey: original.objectKey,
            originalFilename: original.originalFilename,
            mimeType: original.mimeType,
            byteSize: original.byteSize,
            width: original.width,
            height: original.height,
            pdfPageNumber: null,
            pdfPageCount: null,
            pdfDocumentName: null,
            pdfPageText: null,
            pdfTextSpans: null,
            mediaVersion: original.mediaVersion,
            contentHash: original.contentHash,
            contextText: original.contextText,
            contextSource: original.contextSource,
            ocrStatus: original.ocrStatus,
            ocrText: original.ocrText,
            ocrConfidence: original.ocrConfidence,
            ocrWeakWords: original.ocrWeakWords,
            ocrAttemptedAt: original.ocrAttemptedAt ? new Date(original.ocrAttemptedAt) : null,
            translation: original.translation,
            personalNote: original.personalNote,
            sourceUrl: original.sourceUrl,
            updatedAt: new Date(),
          })
          .where(eq(captures.id, captureId));
      } else {
        await tx
          .update(captures)
          .set({
            status: original.status,
            subtitleStartMs: original.subtitleStartMs,
            subtitleEndMs: original.subtitleEndMs,
            contextText: original.contextText,
            contextSource: original.contextSource,
            translation: original.translation,
            personalNote: original.personalNote,
            sourceUrl: original.sourceUrl,
            updatedAt: new Date(),
          })
          .where(eq(captures.id, captureId));
      }

      await tx.delete(captureMedia).where(eq(captureMedia.captureId, captureId));
      await tx.delete(captureMergeSnapshots).where(eq(captureMergeSnapshots.captureId, captureId));
      return { restoredFrameCount: frames.length };
    });
  }

  async countByStatus(input?: { captureSessionId?: string | null; query?: string }): Promise<Record<CaptureStatus, number>> {
    const rows = await this.db
      .select({ status: captures.status, count: sql<number>`count(*)::int` })
      .from(captures)
      .where(and(
        input?.captureSessionId === null
          ? isNull(captures.captureSessionId)
          : input?.captureSessionId
            ? eq(captures.captureSessionId, input.captureSessionId)
            : undefined,
        contextSearchCondition(input?.query),
      ))
      .groupBy(captures.status);
    const counts = Object.fromEntries(captureStatusValues.map((status) => [status, 0])) as Record<CaptureStatus, number>;
    for (const row of rows) counts[row.status] = row.count;
    return counts;
  }


  async update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null> {
    const statusDates = input.status === "curated"
      ? { curatedAt: new Date() }
      : input.status
        ? { curatedAt: null }
        : {};
    const updated = await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: captures.id, textContent: captures.textContent })
        .from(captures)
        .where(eq(captures.id, id))
        .for("update")
        .limit(1);
      if (!current) return null;
      const [row] = await tx
        .update(captures)
        .set({ ...input, ...statusDates, updatedAt: new Date() })
        .where(eq(captures.id, id))
        .returning({ id: captures.id });
      // Replacing a text passage invalidates its paragraph anchors. Encounter
      // links fall back to page level via the foreign key's `on delete set null`.
      if (input.textContent !== undefined && input.textContent !== current.textContent) {
        await tx.delete(captureThreadItems).where(eq(captureThreadItems.captureId, id));
      }
      return row ?? null;
    });
    return updated ? this.findById(updated.id) : null;
  }

  async setSession(ids: string[], captureSessionId: string | null, preserveCurrent: boolean): Promise<number> {
    if (ids.length === 0) return 0;
    return this.db.transaction(async (tx) => {
      const existing = await tx.select({ id: captures.id }).from(captures).where(inArray(captures.id, ids));
      if (existing.length !== ids.length) return 0;
      if (preserveCurrent) {
        const current = await tx.select({
          id: captures.id,
          sourceType: sql<string | null>`coalesce(${captures.sourceType}, ${captureSessions.sourceType})`,
          sourceTitle: sql<string | null>`coalesce(${captures.sourceTitle}, ${captureSessions.sourceTitle})`,
          sourceDetail: sql<string | null>`coalesce(${captures.sourceDetail}, ${captureSessions.sourceDetail})`,
          sourceUrl: sql<string | null>`coalesce(${captures.sourceUrl}, ${captureSessions.sourceUrl})`,
          encounteredAt: sql<Date | null>`coalesce(${captures.encounteredAt}, ${captureSessions.encounteredAt})`,
        }).from(captures).leftJoin(captureSessions, eq(captures.captureSessionId, captureSessions.id)).where(inArray(captures.id, ids));
        await Promise.all(current.map(({ id, ...source }) => tx.update(captures).set(source).where(eq(captures.id, id))));
      } else {
        await tx.update(captures).set({ sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null }).where(inArray(captures.id, ids));
      }
      const rows = await tx.update(captures).set({ captureSessionId, updatedAt: new Date() }).where(inArray(captures.id, ids)).returning({ id: captures.id });
      return rows.length;
    });
  }

  async listMediaBatch(input: { maxMediaVersion: number; limit: number; afterId?: string }): Promise<MediaBatchRow[]> {
    const rows = await this.db
      .select({
        id: captures.id,
        objectKey: captures.objectKey,
        byteSize: captures.byteSize,
        mediaVersion: captures.mediaVersion,
        pdfPageNumber: captures.pdfPageNumber,
      })
      .from(captures)
      .where(and(
        eq(captures.kind, "image"),
        // PDF pages keep their higher render resolution; reprocessing them
        // through the screenshot bound would shrink them.
        isNull(captures.pdfPageNumber),
        sql`${captures.mediaVersion} <= ${input.maxMediaVersion}`,
        input.afterId ? sql`${captures.id} > ${input.afterId}` : undefined,
      ))
      .orderBy(asc(captures.id))
      .limit(input.limit);
    return rows.flatMap((row) => row.objectKey === null || row.byteSize === null
      ? []
      : [{ id: row.id, objectKey: row.objectKey, byteSize: row.byteSize, mediaVersion: row.mediaVersion, pdfPageNumber: row.pdfPageNumber }]);
  }

  async replaceMedia(id: string, input: ReplaceMediaInput): Promise<ReplacedMedia | null> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: captures.id, kind: captures.kind, objectKey: captures.objectKey, mediaVersion: captures.mediaVersion })
        .from(captures)
        .where(eq(captures.id, id))
        .limit(1);
      if (!current || current.kind !== "image" || current.mediaVersion !== input.expectedMediaVersion) return null;
      const [updated] = await tx
        .update(captures)
        .set({
          objectKey: input.objectKey,
          byteSize: input.byteSize,
          width: input.width,
          height: input.height,
          mediaVersion: input.mediaVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(captures.id, id), eq(captures.mediaVersion, input.expectedMediaVersion)))
        .returning({
          id: captures.id,
          objectKey: captures.objectKey,
          byteSize: captures.byteSize,
          width: captures.width,
          height: captures.height,
          mediaVersion: captures.mediaVersion,
        });
      if (!updated || !updated.objectKey || updated.byteSize === null) return null;
      // A merged capture's primary frame mirrors the display image. Keep the
      // carousel row on the optimized object so a later split never restores
      // an object key that the cleanup job has already deleted.
      await tx
        .update(captureMedia)
        .set({
          objectKey: updated.objectKey,
          byteSize: updated.byteSize,
          width: updated.width,
          height: updated.height,
          mediaVersion: updated.mediaVersion,
        })
        .where(and(eq(captureMedia.captureId, id), eq(captureMedia.isPrimary, true)));
      const oldKeys = [current.objectKey].filter(
        (key): key is string => Boolean(key) && key !== updated.objectKey,
      );
      if (oldKeys.length > 0) {
        await tx.insert(mediaDeletionJobs).values(oldKeys.map((objectKey) => ({ id: crypto.randomUUID(), objectKey })));
      }
      return updated;
    });
  }

  async replaceCaptureImage(id: string, input: ReplaceCaptureImageInput): Promise<ReplaceCaptureImageResult> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(captures)
        .where(eq(captures.id, id))
        .for("update")
        .limit(1);
      if (!current) return { kind: "not_found" };
      if (current.kind !== "image") return { kind: "unsupported" };
      const [frame] = await tx
        .select({ id: captureMedia.id })
        .from(captureMedia)
        .where(eq(captureMedia.captureId, id))
        .limit(1);
      if (frame) return { kind: "merged" };
      const [duplicate] = await tx
        .select({
          id: captures.id,
          status: captures.status,
          mimeType: captures.mimeType,
          byteSize: captures.byteSize,
          width: captures.width,
          height: captures.height,
          uploadedAt: captures.uploadedAt,
        })
        .from(captures)
        .where(and(eq(captures.contentHash, input.contentHash), ne(captures.id, id)))
        .limit(1);
      if (duplicate) return { kind: "duplicate", duplicate };

      const now = new Date();
      // Concurrent replacements may both have read the same starting version.
      // The row lock serializes them, and keeping the version monotonic here
      // makes the committed row reflect the latest replacement attempt.
      const mediaVersion = Math.max(input.mediaVersion, (current.mediaVersion ?? 1) + 1);
      const [updated] = await tx
        .update(captures)
        .set({
          status: current.status === "inbox" ? "in_progress" : current.status,
          objectKey: input.objectKey,
          originalFilename: input.originalFilename,
          mimeType: input.mimeType,
          byteSize: input.byteSize,
          width: input.width,
          height: input.height,
          pdfPageNumber: input.pdfPageNumber,
          pdfPageCount: input.pdfPageCount,
          pdfDocumentName: input.pdfDocumentName,
          pdfPageText: input.pdfPageText,
          pdfTextSpans: input.pdfTextSpans,
          mediaVersion,
          contentHash: input.contentHash,
          ocrStatus: input.ocrStatus,
          ocrText: null,
          ocrConfidence: null,
          ocrWeakWords: null,
          ocrAttemptedAt: null,
          updatedAt: now,
        })
        .where(eq(captures.id, id))
        .returning({
          id: captures.id,
          status: captures.status,
          mimeType: captures.mimeType,
          byteSize: captures.byteSize,
          width: captures.width,
          height: captures.height,
          uploadedAt: captures.uploadedAt,
        });
      if (!updated) return { kind: "not_found" };

      await tx.delete(captureThreadItems).where(eq(captureThreadItems.captureId, id));
      const jobs = current.objectKey && current.objectKey !== input.objectKey
        ? [{ id: crypto.randomUUID(), objectKey: current.objectKey }]
        : [];
      if (jobs.length > 0) await tx.insert(mediaDeletionJobs).values(jobs);
      return {
        kind: "replaced",
        capture: updated,
        deletionJobs: jobs.map(({ id: jobId, objectKey }) => ({ jobId, objectKey })),
      };
    });
  }

  async clearCaptureContent(id: string): Promise<ClearCaptureContentResult> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(captures)
        .where(eq(captures.id, id))
        .for("update")
        .limit(1);
      if (!current) return { kind: "not_found" };
      if (current.kind === "moment") return { kind: "unsupported" };
      if (current.kind === "image") {
        const [frame] = await tx
          .select({ id: captureMedia.id })
          .from(captureMedia)
          .where(eq(captureMedia.captureId, id))
          .limit(1);
        if (frame) return { kind: "merged" };
      }

      const now = new Date();
      const nextStatus = current.status === "inbox" ? "in_progress" : current.status;
      await tx.delete(captureThreadItems).where(eq(captureThreadItems.captureId, id));
      if (current.kind === "text") {
        await tx
          .update(captures)
          .set({ status: nextStatus, textContent: null, updatedAt: now })
          .where(eq(captures.id, id));
        return { kind: "cleared", deletionJobs: [] };
      }

      const jobs = current.objectKey
        ? [{ id: crypto.randomUUID(), objectKey: current.objectKey }]
        : [];
      if (jobs.length > 0) await tx.insert(mediaDeletionJobs).values(jobs);
      await tx
        .update(captures)
        .set({
          status: nextStatus,
          objectKey: null,
          originalFilename: null,
          mimeType: null,
          byteSize: null,
          width: null,
          height: null,
          pdfPageNumber: null,
          pdfPageCount: null,
          pdfDocumentName: null,
          pdfPageText: null,
          pdfTextSpans: null,
          contentHash: null,
          ocrStatus: "pending",
          ocrText: null,
          ocrConfidence: null,
          ocrWeakWords: null,
          ocrAttemptedAt: null,
          updatedAt: now,
        })
        .where(eq(captures.id, id));
      return {
        kind: "cleared",
        deletionJobs: jobs.map(({ id: jobId, objectKey }) => ({ jobId, objectKey })),
      };
    });
  }

  async listOcrCandidates(input: ListOcrCandidatesInput): Promise<OcrCandidate[]> {
    const statuses: OcrStatus[] = ["pending"];
    if (input.retryFailed) statuses.push("failed");
    if (input.retrySuggested) statuses.push("suggested");
    const rows = await this.db
      .select({
        id: captures.id,
        objectKey: captures.objectKey,
        width: captures.width,
        height: captures.height,
        ocrStatus: captures.ocrStatus,
      })
      .from(captures)
      .where(and(
        eq(captures.kind, "image"),
        // PDF pages already carry their text layer; automatic OCR would only
        // compete with it. The manual crop reader stays available.
        isNull(captures.pdfPageNumber),
        inArray(captures.ocrStatus, statuses),
        isNotNull(captures.objectKey),
        sql`(${captures.contextText} is null or btrim(${captures.contextText}) = '')`,
        input.captureId ? eq(captures.id, input.captureId) : undefined,
      ))
      .orderBy(asc(captures.uploadedAt), asc(captures.id))
      .limit(input.limit);
    return rows.flatMap((row) => row.objectKey === null || !statuses.includes(row.ocrStatus)
      ? []
      : [{
          id: row.id,
          objectKey: row.objectKey,
          width: row.width,
          height: row.height,
          ocrStatus: row.ocrStatus as OcrCandidate["ocrStatus"],
        }]);
  }

  async recordOcrResult(id: string, input: RecordOcrResultInput): Promise<RecordedOcrResult | null> {
    const applyToContext = input.applyToContext && input.text !== null;
    const allowedStatuses: OcrStatus[] = input.allowSuggested
      ? ["pending", "failed", "suggested"]
      : ["pending", "failed"];
    const contextEmpty = sql`(${captures.contextText} is null or btrim(${captures.contextText}) = '')`;
    const applied = applyToContext ? contextEmpty : sql`false`;
    // When the owner filled Context after the candidate was read, the reading
    // is kept as a suggestion instead of overwriting their text.
    const nextStatus: OcrStatus = applyToContext ? "suggested" : input.status;
    const [updated] = await this.db
      .update(captures)
      .set({
        ocrStatus: sql<OcrStatus>`case when ${applied} then 'applied'::"capture_ocr_status" else ${nextStatus}::"capture_ocr_status" end`,
        contextText: sql<string | null>`case when ${applied} then ${input.text} else ${captures.contextText} end`,
        contextSource: sql<ContextSource | null>`case when ${applied} then 'ocr'::"capture_context_source" else ${captures.contextSource} end`,
        ocrText: input.text,
        ocrConfidence: input.confidence,
        ocrWeakWords: input.weakWords,
        ocrAttemptedAt: input.attemptedAt,
        updatedAt: new Date(),
      })
      .where(and(
        eq(captures.id, id),
        eq(captures.kind, "image"),
        isNull(captures.pdfPageNumber),
        inArray(captures.ocrStatus, allowedStatuses),
      ))
      .returning({
        id: captures.id,
        ocrStatus: captures.ocrStatus,
        contextSource: captures.contextSource,
      });
    if (!updated) return null;
    return {
      id: updated.id,
      ocrStatus: updated.ocrStatus,
      contextApplied: updated.ocrStatus === "applied" && updated.contextSource === "ocr",
    };
  }

  async requestFrames(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const now = new Date();
    const requested = await this.db
      .update(captures)
      .set({
        frameStatus: "queued",
        frameRequestedAt: now,
        frameAttemptedAt: null,
        frameAttemptId: null,
        frameError: null,
        updatedAt: now,
      })
      .where(and(
        inArray(captures.id, ids),
        eq(captures.kind, "moment"),
        or(isNull(captures.frameStatus), eq(captures.frameStatus, "failed")),
      ))
      .returning({ id: captures.id });
    return requested.length;
  }

  async resetInterruptedFrameRequests(staleBefore: Date): Promise<number> {
    const reset = await this.db
      .update(captures)
      .set({ frameStatus: "queued", frameAttemptId: null, updatedAt: new Date() })
      .where(and(
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "processing"),
        // A freshly claimed row belongs to a live worker. Only rows whose
        // attempt has outlived its lease are treated as interrupted.
        or(
          isNull(captures.frameAttemptedAt),
          lt(captures.frameAttemptedAt, staleBefore),
        ),
      ))
      .returning({ id: captures.id });
    return reset.length;
  }

  async listFrameRequests(limit: number): Promise<FrameRequest[]> {
    return this.db
      .select(frameRequestSelection)
      .from(captures)
      .where(and(
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "queued"),
      ))
      .orderBy(asc(captures.frameRequestedAt), asc(captures.id))
      .limit(Math.max(1, Math.min(500, Math.floor(limit))));
  }

  async claimFrameRequests(ids: string[]): Promise<ClaimedFrameRequest[]> {
    if (ids.length === 0) return [];
    const now = new Date();
    const frameAttemptId = crypto.randomUUID();
    return this.db
      .update(captures)
      .set({ frameStatus: "processing", frameAttemptedAt: now, frameAttemptId, updatedAt: now })
      .where(and(
        inArray(captures.id, ids),
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "queued"),
      ))
      .returning(claimedFrameRequestSelection);
  }

  async renewFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    if (ids.length === 0) return 0;
    const now = new Date();
    const renewed = await this.db
      .update(captures)
      .set({ frameAttemptedAt: now, updatedAt: now })
      .where(and(
        inArray(captures.id, ids),
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "processing"),
        eq(captures.frameAttemptId, frameAttemptId),
      ))
      .returning({ id: captures.id });
    return renewed.length;
  }

  async releaseFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    if (ids.length === 0) return 0;
    const released = await this.db
      .update(captures)
      .set({
        frameStatus: "queued",
        frameAttemptId: null,
        frameAttemptedAt: null,
        updatedAt: new Date(),
      })
      .where(and(
        inArray(captures.id, ids),
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "processing"),
        eq(captures.frameAttemptId, frameAttemptId),
      ))
      .returning({ id: captures.id });
    return released.length;
  }

  async completeFrame(id: string, input: CompleteFrameInput): Promise<boolean> {
    const now = new Date();
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(captures)
        .set({
          kind: "image",
          frameStatus: null,
          frameAttemptId: null,
          frameError: null,
          frameAttemptedAt: now,
          objectKey: input.objectKey,
          originalFilename: input.originalFilename,
          mimeType: "image/webp",
          byteSize: input.byteSize,
          width: input.width,
          height: input.height,
          mediaVersion: imagePolicy.mediaVersion,
          contentHash: null,
          ocrStatus: "not_applicable",
          updatedAt: now,
        })
        .where(and(
          eq(captures.id, id),
          eq(captures.kind, "moment"),
          eq(captures.frameStatus, "processing"),
          eq(captures.frameAttemptId, input.frameAttemptId),
          // The frame was rendered from the request snapshot. If the owner
          // edited any of those fields while it rendered, keep the moment and
          // let them request a fresh still instead of attaching stale text.
          sql`${captures.sourceUrl} is not distinct from ${input.sourceUrl}::text`,
          sql`${captures.contextText} is not distinct from ${input.contextText}::text`,
          sql`${captures.subtitleStartMs} is not distinct from ${input.subtitleStartMs}::integer`,
          sql`${captures.subtitleEndMs} is not distinct from ${input.subtitleEndMs}::integer`,
        ))
        .returning({ id: captures.id });
      if (!updated) return false;
      // A merged moment keeps its carousel rows without media. Once a still is
      // generated the primary row must carry the same object so the carousel
      // and a later split both see the image that the Capture row points at.
      await tx
        .update(captureMedia)
        .set({
          objectKey: input.objectKey,
          originalFilename: input.originalFilename,
          mimeType: "image/webp",
          byteSize: input.byteSize,
          width: input.width,
          height: input.height,
          mediaVersion: imagePolicy.mediaVersion,
        })
        .where(and(eq(captureMedia.captureId, id), eq(captureMedia.isPrimary, true)));
      return true;
    });
  }

  async failFrame(id: string, frameAttemptId: string, message: string): Promise<boolean> {
    const now = new Date();
    const [updated] = await this.db
      .update(captures)
      .set({
        frameStatus: "failed",
        frameAttemptId: null,
        frameError: message.slice(0, 4_000),
        frameAttemptedAt: now,
        updatedAt: now,
      })
      .where(and(
        eq(captures.id, id),
        eq(captures.kind, "moment"),
        eq(captures.frameStatus, "processing"),
        eq(captures.frameAttemptId, frameAttemptId),
      ))
      .returning({ id: captures.id });
    return Boolean(updated);
  }

  async deleteMany(ids: string[]): Promise<Array<{ jobId: string; objectKey: string }>> {
    if (ids.length === 0) return [];
    return this.db.transaction(async (tx) => {
      const rows = await tx.select({ objectKey: captures.objectKey }).from(captures).where(inArray(captures.id, ids));
      const frameRows = await tx.select({ objectKey: captureMedia.objectKey }).from(captureMedia).where(inArray(captureMedia.captureId, ids));
      const objectKeys = [...new Set([...rows, ...frameRows].flatMap((row) => row.objectKey ? [row.objectKey] : []))];
      const jobs = objectKeys.map((objectKey) => ({ id: crypto.randomUUID(), objectKey }));
      if (jobs.length > 0) await tx.insert(mediaDeletionJobs).values(jobs);
      await tx.delete(captures).where(inArray(captures.id, ids));
      return jobs.map(({ id: jobId, objectKey }) => ({ jobId, objectKey }));
    });
  }

  async createDeletionJobs(objectKeys: string[]): Promise<void> {
    if (objectKeys.length > 0) {
      await this.db.insert(mediaDeletionJobs).values(objectKeys.map((objectKey) => ({ id: crypto.randomUUID(), objectKey })));
    }
  }

  async completeDeletionJobs(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.db.delete(mediaDeletionJobs).where(inArray(mediaDeletionJobs.id, ids));
  }

  async failDeletionJob(id: string, message: string): Promise<void> {
    await this.db.update(mediaDeletionJobs).set({ attempts: sql`${mediaDeletionJobs.attempts} + 1`, lastError: message.slice(0, 2_000) }).where(eq(mediaDeletionJobs.id, id));
  }
}

function toCaptureMergeSnapshot(
  capture: typeof captures.$inferSelect,
): CaptureMergeSnapshot {
  return {
    id: capture.id,
    captureSessionId: capture.captureSessionId,
    uploadBatchId: capture.uploadBatchId,
    batchPosition: capture.batchPosition,
    status: capture.status,
    kind: capture.kind,
    frameStatus: capture.frameStatus,
    frameRequestedAt: capture.frameRequestedAt?.toISOString() ?? null,
    frameAttemptedAt: capture.frameAttemptedAt?.toISOString() ?? null,
    frameError: capture.frameError,
    textContent: capture.textContent,
    subtitleStartMs: capture.subtitleStartMs,
    subtitleEndMs: capture.subtitleEndMs,
    objectKey: capture.objectKey,
    originalFilename: capture.originalFilename,
    mimeType: capture.mimeType,
    byteSize: capture.byteSize,
    width: capture.width,
    height: capture.height,
    pdfPageNumber: capture.pdfPageNumber,
    pdfPageCount: capture.pdfPageCount,
    pdfDocumentName: capture.pdfDocumentName,
    pdfPageText: capture.pdfPageText,
    pdfTextSpans: capture.pdfTextSpans,
    mediaVersion: capture.mediaVersion,
    contentHash: capture.contentHash,
    contextText: capture.contextText,
    contextSource: capture.contextSource,
    ocrStatus: capture.ocrStatus,
    ocrText: capture.ocrText,
    ocrConfidence: capture.ocrConfidence,
    ocrWeakWords: capture.ocrWeakWords,
    ocrAttemptedAt: capture.ocrAttemptedAt?.toISOString() ?? null,
    translation: capture.translation,
    personalNote: capture.personalNote,
    sourceType: capture.sourceType,
    sourceTitle: capture.sourceTitle,
    sourceDetail: capture.sourceDetail,
    sourceUrl: capture.sourceUrl,
    encounteredAt: capture.encounteredAt?.toISOString() ?? null,
    uploadedAt: capture.uploadedAt.toISOString(),
    curatedAt: capture.curatedAt?.toISOString() ?? null,
    updatedAt: capture.updatedAt.toISOString(),
  };
}

function fromCaptureMergeSnapshot(
  snapshot: CaptureMergeSnapshot,
): typeof captures.$inferInsert {
  return {
    id: snapshot.id,
    captureSessionId: snapshot.captureSessionId,
    uploadBatchId: snapshot.uploadBatchId,
    batchPosition: snapshot.batchPosition,
    status: snapshot.status,
    kind: snapshot.kind,
    frameStatus: snapshot.frameStatus,
    frameRequestedAt: snapshot.frameRequestedAt ? new Date(snapshot.frameRequestedAt) : null,
    frameAttemptedAt: snapshot.frameAttemptedAt ? new Date(snapshot.frameAttemptedAt) : null,
    frameError: snapshot.frameError,
    textContent: snapshot.textContent,
    subtitleStartMs: snapshot.subtitleStartMs,
    subtitleEndMs: snapshot.subtitleEndMs,
    objectKey: snapshot.objectKey,
    originalFilename: snapshot.originalFilename,
    mimeType: snapshot.mimeType,
    byteSize: snapshot.byteSize,
    width: snapshot.width,
    height: snapshot.height,
    pdfPageNumber: snapshot.pdfPageNumber ?? null,
    pdfPageCount: snapshot.pdfPageCount ?? null,
    pdfDocumentName: snapshot.pdfDocumentName ?? null,
    pdfPageText: snapshot.pdfPageText ?? null,
    pdfTextSpans: snapshot.pdfTextSpans ?? null,
    mediaVersion: snapshot.mediaVersion,
    contentHash: snapshot.contentHash,
    contextText: snapshot.contextText,
    contextSource: snapshot.contextSource,
    ocrStatus: snapshot.ocrStatus,
    ocrText: snapshot.ocrText,
    ocrConfidence: snapshot.ocrConfidence,
    ocrWeakWords: snapshot.ocrWeakWords,
    ocrAttemptedAt: snapshot.ocrAttemptedAt ? new Date(snapshot.ocrAttemptedAt) : null,
    translation: snapshot.translation,
    personalNote: snapshot.personalNote,
    sourceType: snapshot.sourceType,
    sourceTitle: snapshot.sourceTitle,
    sourceDetail: snapshot.sourceDetail,
    sourceUrl: snapshot.sourceUrl,
    encounteredAt: snapshot.encounteredAt ? new Date(snapshot.encounteredAt) : null,
    uploadedAt: new Date(snapshot.uploadedAt),
    curatedAt: snapshot.curatedAt ? new Date(snapshot.curatedAt) : null,
    updatedAt: new Date(snapshot.updatedAt),
  };
}

/**
 * Capture search is intentionally language-agnostic: every word must appear
 * somewhere in the capture's original text, so order and copied punctuation do
 * not decide whether a card is found. Text captures keep their passage in
 * `text_content`, while images keep user-written context in `context_text`;
 * never scan the passage column for images.
 */
function contextSearchCondition(query: string | undefined) {
  if (!query) return undefined;
  const tokens = captureSearchTokens(query);
  if (tokens.length === 0) return undefined;
  return and(...tokens.map((token) => {
    const pattern = `%${escapeLikePattern(token)}%`;
    return or(
      ilike(captures.contextText, pattern),
      and(eq(captures.kind, "text"), ilike(captures.textContent, pattern)),
    );
  }));
}

function toCaptureWithOverrides(record: Omit<CaptureWithCuration, "sourceOverrides"> & {
  sourceTypeOverride: string | null; sourceTitleOverride: string | null; sourceDetailOverride: string | null; sourceUrlOverride: string | null; encounteredAtOverride: Date | null;
}): CaptureWithCuration {
  const { sourceTypeOverride, sourceTitleOverride, sourceDetailOverride, sourceUrlOverride, encounteredAtOverride, ...capture } = record;
  return { ...capture, sourceOverrides: { sourceType: sourceTypeOverride, sourceTitle: sourceTitleOverride, sourceDetail: sourceDetailOverride, sourceUrl: sourceUrlOverride, encounteredAt: encounteredAtOverride } };
}

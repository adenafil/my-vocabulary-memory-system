import { AppError } from "../../http/errors";
import type { ImageProcessor, ProcessedImageSet } from "../../infrastructure/image/image-processor";
import { imagePolicy } from "../../infrastructure/image/image-policy";
import { detectImageMimeType } from "../../infrastructure/image/image-signature";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { captureObjectKey, captureReplacementObjectKey } from "../../infrastructure/storage/storage-keys";
import { decodeCaptureCursor, encodeCaptureCursor, INBOX_DEFAULT_CURSOR_VERSION } from "./capture-cursor";
import { presignPublicFrames, type PublicCaptureFrame } from "./capture-frames";
import { appendSourceNotes, DEFAULT_SUBTITLE_CONTEXT_LIMIT, mergeFrameContexts } from "./capture-merge";
import { deleteMediaObjects } from "./media-deletion";
import { normalizeCaptureSearch } from "./capture-search";
import { MAX_THREAD_ITEMS, MAX_THREAD_ITEM_CHARS } from "./capture-thread";
import type {
  CaptureRepository,
  CaptureSort,
  CaptureStatus,
  CaptureWithCuration,
  DuplicateCapture,
  PdfTextSpan,
  ReplacedCaptureContent,
  SaveThreadItemInput,
  UpdateCapture,
} from "./capture.repository";

export type { PdfTextSpan };
import type { EncounterRepository } from "../encounters/encounter.repository";
import type { CaptureSessionRepository } from "../capture-sessions/capture-session.repository";
import { isYouTubeUrl } from "../video-imports/youtube-url";

export type PdfPageMetadata = {
  pageNumber: number;
  pageCount: number;
  documentName: string;
  pageText: string;
  textSpans: PdfTextSpan[];
};

export type CaptureUpload = {
  bytes: Uint8Array;
  contentType: string;
  originalFilename: string | null;
  uploadBatchId?: string | null;
  batchPosition?: number | null;
  /** Set when the image is one rendered page of a PDF import. */
  pdf?: PdfPageMetadata | null;
};

export type CaptureUploadResult = DuplicateCapture & { duplicate: boolean };

async function pdfPageContentHash(
  imageContentHash: string,
  pdf: Pick<PdfPageMetadata, "documentName" | "pageNumber" | "pageCount">,
): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify([
    "wordkeep:pdf-page:v1",
    pdf.documentName,
    pdf.pageNumber,
    pdf.pageCount,
    imageContentHash,
  ]));
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Buffer.from(digest).toString("hex");
}

export type CreateTextCaptureInput = {
  textContent: string;
  sourceType?: string | null | undefined;
  sourceTitle?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  captureSessionId?: string | null | undefined;
  clientRequestId?: string | null | undefined;
};

export type CreateTextCaptureResult = {
  capture: ReturnType<typeof toPublicCapture>;
  duplicate: boolean;
};

export type CreateTextBatchInput = {
  batchId: string;
  chunks: Array<{ id: string; position: number; textContent: string }>;
  sourceType?: string | null | undefined;
  sourceTitle?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  captureSessionId?: string | null | undefined;
};

export type CreateTextBatchResult = {
  captures: Array<ReturnType<typeof toPublicCapture>>;
  createdCount: number;
  duplicate: boolean;
};

export class CaptureService {
  constructor(
    private readonly repository: CaptureRepository,
    private readonly storage: ObjectStorage,
    private readonly imageProcessor: ImageProcessor,
    private readonly temporaryUrlTtlSeconds: number,
    private readonly encounters?: EncounterRepository,
    private readonly captureSessions?: CaptureSessionRepository,
  ) {}

  private async processImageUpload(input: CaptureUpload): Promise<{
    pdf: PdfPageMetadata | null;
    processed: ProcessedImageSet;
    contentHash: string;
  }> {
    if (input.bytes.byteLength === 0) {
      throw new AppError("EMPTY_IMAGE", "The uploaded image is empty.", 400);
    }
    if (input.bytes.byteLength > imagePolicy.maximumFileSizeBytes) {
      throw new AppError("IMAGE_TOO_LARGE", "The uploaded image exceeds the size limit.", 413);
    }
    if (!(imagePolicy.allowedMimeTypes as readonly string[]).includes(input.contentType)) {
      throw new AppError("UNSUPPORTED_IMAGE_TYPE", "The uploaded image type is not supported.", 400);
    }

    const detectedMimeType = detectImageMimeType(input.bytes);
    if (!detectedMimeType || detectedMimeType !== input.contentType) {
      throw new AppError("INVALID_IMAGE_SIGNATURE", "The file content does not match its image type.", 400);
    }

    const pdf = input.pdf ? normalizePdfMetadata(input.pdf) : null;
    const processed = await this.imageProcessor.process(
      input.bytes,
      pdf ? { maximumDimension: imagePolicy.pdfDisplay.maximumDimension } : undefined,
    );
    // Blank PDF pages can render to identical image bytes. Include the page
    // identity in the stored hash so each page is distinct while re-uploading
    // the same page still deduplicates.
    const contentHash = pdf ? await pdfPageContentHash(processed.contentHash, pdf) : processed.contentHash;
    return { pdf, processed, contentHash };
  }

  async upload(input: CaptureUpload): Promise<CaptureUploadResult> {
    const { pdf, processed, contentHash } = await this.processImageUpload(input);
    const duplicate = await this.findDuplicate(contentHash, processed.contentHash, pdf);
    if (duplicate) return { ...duplicate, duplicate: true };
    let membership = { captureSessionId: null as string | null, uploadBatchId: null as string | null, batchPosition: null as number | null };
    if (input.uploadBatchId) {
      const batch = await this.captureSessions?.findUploadBatch(input.uploadBatchId);
      if (!batch) throw new AppError("UPLOAD_BATCH_NOT_FOUND", "Upload batch was not found.", 404);
      if (input.batchPosition === null || input.batchPosition === undefined || input.batchPosition < 0 || input.batchPosition >= batch.expectedCount) {
        throw new AppError("INVALID_BATCH_POSITION", "Batch position is outside the upload manifest.", 400);
      }
      membership = { captureSessionId: batch.captureSessionId, uploadBatchId: batch.id, batchPosition: input.batchPosition };
    }
    const id = crypto.randomUUID();
    const objectKey = captureObjectKey(id);
    const attemptedKeys: string[] = [];

    try {
      attemptedKeys.push(objectKey);
      await this.storage.put(objectKey, processed.display.bytes, {
        contentType: processed.display.mimeType,
      });

      const created = await this.repository.createImageIfAbsent({
        id,
        kind: "image",
        textContent: null,
        objectKey,
        originalFilename: input.originalFilename,
        mimeType: processed.display.mimeType,
        byteSize: processed.display.bytes.byteLength,
        width: processed.display.width,
        height: processed.display.height,
        mediaVersion: imagePolicy.mediaVersion,
        contentHash,
        pdfPageNumber: pdf?.pageNumber ?? null,
        pdfPageCount: pdf?.pageCount ?? null,
        pdfDocumentName: pdf?.documentName ?? null,
        pdfPageText: pdf?.pageText ?? null,
        pdfTextSpans: pdf?.textSpans ?? null,
        ...membership,
      });
      if (!created) {
        await this.cleanupUploadedObjects(attemptedKeys);
        const concurrentDuplicate = await this.findDuplicate(contentHash, processed.contentHash, pdf);
        if (!concurrentDuplicate) throw new Error("Duplicate capture was not found after a content hash conflict.");
        return { ...concurrentDuplicate, duplicate: true };
      }
      return {
        id: created.id,
        status: created.status,
        mimeType: created.mimeType,
        byteSize: created.byteSize,
        width: created.width,
        height: created.height,
        uploadedAt: created.uploadedAt,
        duplicate: false,
      };
    } catch (error) {
      await this.cleanupUploadedObjects(attemptedKeys);
      throw error;
    }
  }

  private async findDuplicate(
    contentHash: string,
    imageContentHash: string,
    pdf: PdfPageMetadata | null,
  ): Promise<DuplicateCapture | null> {
    const duplicate = await this.repository.findByContentHash(contentHash);
    if (duplicate || !pdf) return duplicate;
    // Pages imported before PDF-specific hashes still carry the raw image hash.
    return this.repository.findPdfPageByContentHash({
      documentName: pdf.documentName,
      pageNumber: pdf.pageNumber,
      pageCount: pdf.pageCount,
      contentHash: imageContentHash,
    });
  }

  private async cleanupUploadedObjects(objectKeys: string[]): Promise<void> {
    const results = await Promise.allSettled(objectKeys.map((key) => this.storage.delete(key)));
    const failedKeys = results.flatMap((result, index) => result.status === "rejected" ? [objectKeys[index]!] : []);
    await this.repository.createDeletionJobs(failedKeys);
  }

  async createText(input: CreateTextCaptureInput): Promise<CreateTextCaptureResult> {
    const textContent = input.textContent.trim();
    if (!textContent) {
      throw new AppError("TEXT_CONTENT_REQUIRED", "Text content is required.", 400);
    }
    let captureSessionId: string | null = null;
    if (input.captureSessionId) {
      const session = await this.captureSessions?.findById(input.captureSessionId);
      if (!session) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
      captureSessionId = session.id;
    }
    const clientRequestId = input.clientRequestId ?? null;
    if (clientRequestId) {
      const existing = await this.repository.findById(clientRequestId);
      if (existing) {
        if (existing.kind !== "text") {
          throw new AppError("CLIENT_REQUEST_CONFLICT", "This share was already saved with a different kind.", 409);
        }
        return { capture: toPublicCapture(existing), duplicate: true };
      }
    }
    const id = clientRequestId ?? crypto.randomUUID();
    let created: Awaited<ReturnType<CaptureRepository["create"]>>;
    try {
      created = await this.repository.create({
        id,
        kind: "text",
        textContent,
        objectKey: null,
        originalFilename: null,
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        mediaVersion: 1,
        contentHash: null,
        captureSessionId,
        ...(input.sourceType !== undefined ? { sourceType: input.sourceType } : {}),
        ...(input.sourceTitle !== undefined ? { sourceTitle: input.sourceTitle } : {}),
        ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
      });
    } catch (error) {
      // A retry that lost its response can race a concurrent retry on the
      // same idempotency key. Recover by returning the winner instead of a
      // duplicate capture.
      if (clientRequestId) {
        const existing = await this.repository.findById(clientRequestId);
        if (existing && existing.kind === "text") {
          return { capture: toPublicCapture(existing), duplicate: true };
        }
      }
      throw error;
    }
    const record = await this.repository.findById(created.id);
    if (!record) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    return { capture: toPublicCapture(record), duplicate: false };
  }

  async createTextBatch(input: CreateTextBatchInput): Promise<CreateTextBatchResult> {
    const chunks = input.chunks
      .map((chunk) => ({
        ...chunk,
        textContent: chunk.textContent.trim(),
      }))
      .sort((first, second) => first.position - second.position);
    if (chunks.length === 0 || chunks.some((chunk) => !chunk.textContent)) {
      throw new AppError("TEXT_CONTENT_REQUIRED", "Text content is required.", 400);
    }

    let captureSessionId: string | null = null;
    if (input.captureSessionId) {
      const session = await this.captureSessions?.findById(input.captureSessionId);
      if (!session) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
      captureSessionId = session.id;
    }

    const result = await this.repository.createTextBatch({
      batchId: input.batchId,
      captureSessionId,
      chunks,
      ...(input.sourceType !== undefined ? { sourceType: input.sourceType } : {}),
      ...(input.sourceTitle !== undefined ? { sourceTitle: input.sourceTitle } : {}),
      ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
    });

    const savedById = new Map(result.captures.map((capture) => [capture.id, capture]));
    const matchesRequest = result.captures.length === chunks.length && chunks.every((chunk) => {
      const capture = savedById.get(chunk.id);
      return capture !== undefined
        && capture.kind === "text"
        && capture.uploadBatchId === input.batchId
        && capture.batchPosition === chunk.position
        && capture.textContent === chunk.textContent
        && capture.captureSessionId === captureSessionId
        && capture.sourceOverrides.sourceType === (input.sourceType ?? null)
        && capture.sourceOverrides.sourceTitle === (input.sourceTitle ?? null)
        && capture.sourceOverrides.sourceUrl === (input.sourceUrl ?? null);
    });
    if (!matchesRequest) {
      throw new AppError("TEXT_BATCH_CONFLICT", "Some cards in this batch were already saved with different text or selection. Check the Inbox, or split the page again to save this version.", 409);
    }

    return {
      captures: result.captures.map(toPublicCapture),
      createdCount: result.createdCount,
      duplicate: result.createdCount === 0,
    };
  }

  async list(input: { status?: CaptureStatus; limit: number; cursor?: string; captureSessionId?: string | null; sort?: CaptureSort; seed?: string; query?: string }) {
    const sort = input.sort ?? "default";
    const seed = input.seed?.trim() ? input.seed.trim() : undefined;
    const query = normalizeCaptureSearch(input.query);
    if (sort === "random" && !seed) throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    const cursor = input.cursor ? decodeCaptureCursor(input.cursor) : undefined;
    if (cursor) {
      const cursorSort = cursor.sort ?? "default";
      if (cursorSort !== sort) throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [{ path: "cursor", message: "Cursor does not match the requested sort order." }]);
      if (sort === "random" && cursor.seed !== seed) throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [{ path: "cursor", message: "Cursor does not match the requested seed." }]);
      if (cursor.query !== query) throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [{ path: "cursor", message: "Cursor does not match the requested text search." }]);
      // Pre-story-order Inbox cursors carried only uploadedAt+id, even when
      // the cursor row belonged to a batch. The new default groups by batch
      // time and orders by batch id/position, so such a cursor would be read
      // as a loose capture and skip the rest of its batch. Version the
      // default-order cursor: any default Inbox cursor without the current
      // version forces a reload of the first page. A lone batch position (no
      // batch time, no batch id) is still a current cursor for a detached
      // capture whose batch row is gone, so it keeps working once versioned.
      if (sort === "default" && !input.captureSessionId && cursor.v !== INBOX_DEFAULT_CURSOR_VERSION) {
        throw new AppError("CAPTURE_LIST_CHANGED", "The inbox list changed. Reload the first page.", 409, [{ path: "cursor", message: "Cursor is from an older version. Reload the first page." }]);
      }
    }
    const records = await this.repository.list({
      ...(input.status ? { status: input.status } : {}),
      limit: input.limit + 1,
      ...(cursor ? { cursor } : {}),
      ...(input.captureSessionId !== undefined ? { captureSessionId: input.captureSessionId } : {}),
      sort,
      ...(seed ? { seed } : {}),
      ...(query ? { query } : {}),
    });
    const hasNextPage = records.length > input.limit;
    const page = records.slice(0, input.limit);
    const captures = await Promise.all(page.map((capture) => this.withImageUrl(capture)));
    const lastCapture = page.at(-1);
    const isInboxDefault = sort === "default" && !input.captureSessionId;
    return {
      captures,
      nextCursor: hasNextPage && lastCapture
        // Carry the batch position even when its batch is gone (detached
        // session): without it the next page repeats the cursor row, whose
        // stored position still compares greater than the -1 default.
        // `v` marks the story-order cursor so pre-deployment cursors (which
        // carried neither batch field for Inbox pages) are rejected instead
        // of skipping the rest of a batch.
        ? encodeCaptureCursor({ uploadedAt: lastCapture.uploadedAt, id: lastCapture.id, ...(isInboxDefault ? { v: INBOX_DEFAULT_CURSOR_VERSION } : {}), ...(lastCapture.uploadBatchId ? { uploadBatchId: lastCapture.uploadBatchId } : {}), ...(lastCapture.batchCreatedAt ? { batchCreatedAt: lastCapture.batchCreatedAt } : {}), ...(lastCapture.batchPosition != null ? { batchPosition: lastCapture.batchPosition } : {}), ...(sort !== "default" ? { sort } : {}), ...(seed ? { seed } : {}), ...(query ? { query } : {}) })
        : null,
    };
  }

  async counts(input?: { captureSessionId?: string | null; query?: string }) {
    const query = normalizeCaptureSearch(input?.query);
    const byStatus = await this.repository.countByStatus(input
      ? { ...(input.captureSessionId !== undefined ? { captureSessionId: input.captureSessionId } : {}), ...(query ? { query } : {}) }
      : undefined);
    return { byStatus, total: Object.values(byStatus).reduce((sum, count) => sum + count, 0) };
  }

  async explore(input: { limit: number; cursor?: string; sort: "random" | "oldest" | "newest"; seed?: string }) {
    if (!this.encounters) throw new AppError("EXPLORE_UNAVAILABLE", "Explore is unavailable.", 503);
    const seed = input.seed?.trim() || undefined;
    if (input.sort === "random" && !seed) throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    const cursor = input.cursor ? decodeCaptureCursor(input.cursor) : undefined;
    if (cursor && (cursor.sort !== input.sort || (input.sort === "random" && cursor.seed !== seed))) throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [{ path: "cursor", message: "Cursor does not match the requested order and seed." }]);
    const selected = await this.repository.list({
      statuses: ["in_progress", "curated"],
      limit: input.limit + 1,
      ...(cursor ? { cursor } : {}),
      sort: input.sort,
      ...(seed ? { seed } : {}),
      hasEncounters: true,
    });
    const hasNextPage = selected.length > input.limit;
    const page = selected.slice(0, input.limit);
    const linked = await this.encounters.listByCaptures(page.map(capture => capture.id));
    const byCapture = new Map<string, typeof linked>();
    for (const encounter of linked) byCapture.set(encounter.captureId, [...(byCapture.get(encounter.captureId) ?? []), encounter]);
    const captures = await Promise.all(page.map(async capture => ({
      ...(await this.withImageUrl(capture)),
      encounters: (byCapture.get(capture.id) ?? []).map(({ captureId: _captureId, ...encounter }) => encounter),
    })));
    const last = page.at(-1);
    return { captures, nextCursor: hasNextPage && last ? encodeCaptureCursor({ uploadedAt: last.uploadedAt, id: last.id, sort: input.sort, ...(seed ? { seed } : {}) }) : null };
  }

  async getById(id: string) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const [encounters, threadItems] = await Promise.all([
      this.encounters ? this.encounters.listByCapture(id) : Promise.resolve([]),
      this.repository.listThreadItems(id),
    ]);
    const publicCapture = await this.withImageUrl(capture);
    return {
      ...publicCapture,
      encounters,
      threadItems,
      frames: await this.getFrames(capture, publicCapture.imageUrl),
    };
  }

  /**
   * Replaces the ordered paragraphs of one capture's Thread. Existing ids are
   * kept, omitted paragraphs are deleted (their encounters fall back to
   * capture-level context), and new paragraphs are inserted in order.
   */
  async saveThread(captureId: string, input: SaveThreadItemInput[]) {
    const capture = await this.repository.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (input.length > MAX_THREAD_ITEMS) {
      throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
        { path: "items", message: `A Thread can hold at most ${MAX_THREAD_ITEMS} paragraphs.` },
      ]);
    }
    const existing = await this.repository.listThreadItems(captureId);
    const existingIds = new Set(existing.map((item) => item.id));
    const seenIds = new Set<string>();
    const normalized: SaveThreadItemInput[] = input.map((item, index) => {
      const text = item.text.trim();
      if (!text) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: `items.${index}.text`, message: "Paragraph text is required." },
        ]);
      }
      if (text.length > MAX_THREAD_ITEM_CHARS) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: `items.${index}.text`, message: `A paragraph can hold at most ${MAX_THREAD_ITEM_CHARS.toLocaleString("en-US")} characters.` },
        ]);
      }
      if (item.id) {
        if (seenIds.has(item.id)) {
          throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
            { path: `items.${index}.id`, message: "Each paragraph id must be unique." },
          ]);
        }
        seenIds.add(item.id);
        if (!existingIds.has(item.id)) {
          throw new AppError("THREAD_ITEM_NOT_FOUND", "Paragraph was not found on this capture.", 404);
        }
      }
      const startOffset = item.startOffset ?? null;
      const endOffset = item.endOffset ?? null;
      if ((startOffset === null) !== (endOffset === null)) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: `items.${index}.startOffset`, message: "Send start and end offsets together." },
        ]);
      }
      if (startOffset !== null && endOffset !== null && (startOffset < 0 || endOffset < startOffset)) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: `items.${index}.startOffset`, message: "Paragraph offsets must be non-negative and ordered." },
        ]);
      }
      const translation = item.translation === undefined
        ? existing.find((row) => row.id === item.id)?.translation ?? null
        : (item.translation?.trim() || null);
      if (translation !== null && translation.length > 10_000) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: `items.${index}.translation`, message: "A paragraph translation can hold at most 10,000 characters." },
        ]);
      }
      return {
        ...(item.id ? { id: item.id } : {}),
        text,
        translation,
        startOffset,
        endOffset,
      };
    });
    const saved = await this.repository.saveThreadItems(captureId, normalized);
    if (!saved) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (capture.status === "inbox") await this.repository.update(captureId, { status: "in_progress" });
    return { capture: await this.getById(captureId) };
  }

  async deleteThreadItem(captureId: string, itemId: string) {
    const capture = await this.repository.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const deleted = await this.repository.deleteThreadItem(captureId, itemId);
    if (!deleted) throw new AppError("THREAD_ITEM_NOT_FOUND", "Paragraph was not found on this capture.", 404);
    return { capture: await this.getById(captureId) };
  }

  private async getFrames(capture: CaptureWithCuration, primaryImageUrl: string | null): Promise<PublicCaptureFrame[]> {
    if (capture.kind === "text") return [];
    const frames = await this.repository.listFrames(capture.id);
    if (frames.length === 0) {
      // A merged moment owns frame rows even before its still exists. An
      // unmerged moment has no carousel at all.
      if (capture.kind === "moment") return [];
      return [{
        id: capture.id,
        isPrimary: true,
        sourceCaptureId: capture.id,
        imageUrl: primaryImageUrl,
        mimeType: capture.mimeType ?? null,
        width: capture.width ?? null,
        height: capture.height ?? null,
        subtitleStartMs: capture.subtitleStartMs ?? null,
        subtitleEndMs: capture.subtitleEndMs ?? null,
        contextText: capture.contextText,
        sourceUrl: capture.sourceUrl ?? null,
      }];
    }
    return presignPublicFrames({
      frames,
      primaryImageUrl,
      storage: this.storage,
      temporaryUrlTtlSeconds: this.temporaryUrlTtlSeconds,
    });
  }

  /**
   * Queues one timestamp-only capture for frame generation. The actual
   * download and ffmpeg work is owned by the `video:frames` worker.
   */
  async requestFrame(id: string) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (capture.kind !== "moment") {
      throw new AppError(
        "CAPTURE_NOT_MOMENT",
        "Only a video moment without a frame can be generated.",
        409,
      );
    }
    if (!capture.sourceUrl?.trim()) {
      throw new AppError("CAPTURE_MOMENT_SOURCE_MISSING", "This moment has no YouTube source.", 409);
    }
    await this.repository.requestFrames([id]);
    return this.getById(id);
  }

  /**
   * Queues several captures at once. Image and text captures are skipped so a
   * mixed selection still works without failing the whole action.
   */
  async requestFrames(ids: string[]) {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) {
      throw new AppError("CAPTURE_IDS_REQUIRED", "Choose at least one capture.", 400);
    }
    const records = await Promise.all(uniqueIds.map((id) => this.repository.findById(id)));
    if (records.some((record) => !record)) {
      throw new AppError("CAPTURE_NOT_FOUND", "One or more captures were not found.", 404);
    }
    const moments = records.filter((record): record is CaptureWithCuration =>
      record !== null && record.kind === "moment" && Boolean(record.sourceUrl?.trim())
    );
    const requestedCount = await this.repository.requestFrames(moments.map((record) => record.id));
    return {
      requestedCount,
      skippedCount: uniqueIds.length - moments.length,
    };
  }

  /**
   * Fold adjacent video frames into one Capture. The target keeps its row and
   * image; source rows are removed after their frames, context, timestamps,
   * notes, and encounters move into the target inside one transaction.
   */
  async mergeFrames(targetId: string, sourceIds: string[]) {
    const uniqueSourceIds = [...new Set(sourceIds)].filter((id) => id !== targetId);
    if (uniqueSourceIds.length === 0 || uniqueSourceIds.length !== sourceIds.length) {
      throw new AppError("MERGE_FRAMES_INVALID", "Choose at least one different frame to merge.", 400);
    }
    const [target, ...sources] = await Promise.all([
      this.repository.findById(targetId),
      ...uniqueSourceIds.map((id) => this.repository.findById(id)),
    ]);
    if (!target || sources.some((source) => !source)) {
      throw new AppError("CAPTURE_NOT_FOUND", "One or more captures were not found.", 404);
    }
    const frames = [target, ...sources] as CaptureWithCuration[];
    if (frames.some((frame) => frame.kind !== frames[0]!.kind)) {
      throw new AppError(
        "MERGE_FRAMES_KIND_MISMATCH",
        "Merge frames of the same kind: all images or all timestamp-only moments.",
        400,
      );
    }
    if (target.kind === "text") {
      throw new AppError("MERGE_FRAMES_VIDEO_ONLY", "Only video frames or moments can be merged.", 400);
    }
    if ((target.frameCount ?? 0) > 0 || sources.some((source) => (source!.frameCount ?? 0) > 0)) {
      throw new AppError("MERGE_FRAMES_ALREADY_MERGED", "One of these captures already contains multiple frames. Split it before merging again.", 409);
    }

    const [targetCue, ...sourceCues] = await Promise.all([
      this.repository.findVideoCue(target.id),
      ...sources.map((source) => this.repository.findVideoCue(source!.id)),
    ]);
    if (!targetCue || sourceCues.some((cue) => !cue)) {
      throw new AppError("MERGE_FRAMES_VIDEO_ONLY", "Only frames or moments from a video import can be merged.", 400);
    }
    const cues = [targetCue, ...sourceCues];
    if (cues.some((cue) => cue!.videoImportId !== targetCue.videoImportId)) {
      throw new AppError("MERGE_FRAMES_DIFFERENT_VIDEO", "Frames must come from the same video import.", 400);
    }
    if (sources.some((source) => source!.captureSessionId !== target.captureSessionId)) {
      throw new AppError("MERGE_FRAMES_SESSION_MISMATCH", "Frames must belong to the same Session before they can be merged.", 409);
    }
    const orderedCues = [...cues].sort((left, right) => left!.position - right!.position);
    for (let index = 1; index < orderedCues.length; index += 1) {
      if (orderedCues[index]!.position !== orderedCues[index - 1]!.position + 1) {
        throw new AppError("MERGE_FRAMES_NOT_CONTIGUOUS", "Choose adjacent subtitle cues with no gaps.", 400);
      }
    }

    const orderedFrames = orderedCues.map((cue) => {
      const match = frames.find((frame) => frame.id === cue!.id);
      if (!match) throw new AppError("CAPTURE_NOT_FOUND", "One or more captures were not found.", 404);
      return { frame: match, cue: cue! };
    });
    // A manually trimmed capture owns a corrected cue range. Prefer it over the
    // original SRT row so edits survive a merge and its later split.
    const timingOf = (frame: CaptureWithCuration, cue: { startMs: number; endMs: number }) => ({
      startMs: frame.subtitleStartMs ?? cue.startMs,
      endMs: frame.subtitleEndMs ?? cue.endMs,
    });
    const contextText = mergeFrameContexts(orderedFrames.map(({ frame, cue }) => ({
      position: cue.position,
      cueText: cue.text,
      contextText: frame.contextText,
    })));
    const contextSource = frames.some((frame) => frame.contextSource === "manual")
      ? "manual" as const
      : frames.some((frame) => frame.contextSource === "subtitle_auto")
        ? "subtitle_auto" as const
        : "subtitle" as const;
    const sourceOrder = orderedFrames.filter(({ frame }) => frame.id !== target.id);
    const translation = appendSourceNotes(
      target.translation,
      sourceOrder.map(({ frame, cue }) => ({ ...timingOf(frame, cue), text: frame.translation })),
    );
    const personalNote = appendSourceNotes(
      target.personalNote,
      sourceOrder.map(({ frame, cue }) => ({ ...timingOf(frame, cue), text: frame.personalNote })),
    );
    const result = await this.repository.mergeFrames({
      targetId,
      sourceIds: uniqueSourceIds,
      contextText,
      contextSource,
      subtitleStartMs: Math.min(...orderedFrames.map(({ frame, cue }) => timingOf(frame, cue).startMs)),
      subtitleEndMs: Math.max(...orderedFrames.map(({ frame, cue }) => timingOf(frame, cue).endMs)),
      translation,
      personalNote,
      sourceUrl: target.sourceUrl ?? orderedFrames.find(({ frame }) => frame.sourceUrl)?.frame.sourceUrl ?? null,
      status: target.status === "inbox" ? "in_progress" : target.status,
    });
    if (!result) {
      throw new AppError("MERGE_FRAMES_CONFLICT", "The frames changed while they were being merged. Reload and try again.", 409);
    }
    return {
      capture: await this.getById(result.targetId),
      movedEncounterCount: result.movedEncounterCount,
    };
  }

  async splitFrames(id: string) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const result = await this.repository.splitFrames(id);
    if (!result) {
      throw new AppError("CAPTURE_NOT_MERGED", "This capture does not contain merged frames.", 409);
    }
    return { capture: await this.getById(id), restoredFrameCount: result.restoredFrameCount };
  }

  async getSubtitleContext(id: string, limit = DEFAULT_SUBTITLE_CONTEXT_LIMIT) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const context = await this.repository.findSubtitleContext(id, limit);
    if (!context) {
      throw new AppError(
        "SUBTITLE_CONTEXT_UNAVAILABLE",
        "This capture has no subtitle cues.",
        404,
      );
    }
    return context;
  }

  /** Every image capture response carries a short-lived URL for its display object. */
  private async withImageUrl(capture: CaptureWithCuration) {
    return {
      ...toPublicCapture(capture),
      imageUrl: capture.objectKey
        ? await this.storage.createTemporaryReadUrl(capture.objectKey, this.temporaryUrlTtlSeconds)
        : null,
    };
  }

  async getImage(id: string) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (capture.kind !== "image" || !capture.objectKey) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }
    if (!(await this.storage.exists(capture.objectKey))) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }
    const stored = await this.storage.get(capture.objectKey);
    if (stored.bytes.byteLength === 0) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }
    const contentType = stored.contentType ?? capture.mimeType ?? "image/webp";
    return {
      bytes: stored.bytes,
      contentType,
      filename: `wordkeep-capture-${capture.id}.${extensionForImageContentType(contentType)}`,
    };
  }

  async getFrameImage(captureId: string, frameId: string) {
    const capture = await this.repository.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const frame = await this.repository.findFrame(captureId, frameId);
    if (!frame) throw new AppError("CAPTURE_FRAME_NOT_FOUND", "Frame was not found.", 404);
    if (!frame.objectKey) {
      throw new AppError("CAPTURE_FRAME_NOT_FOUND", "This moment has no still frame yet.", 404);
    }
    if (!(await this.storage.exists(frame.objectKey))) {
      throw new AppError("CAPTURE_FRAME_NOT_FOUND", "Frame image is not available.", 404);
    }
    const stored = await this.storage.get(frame.objectKey);
    if (stored.bytes.byteLength === 0) {
      throw new AppError("CAPTURE_FRAME_NOT_FOUND", "Frame image is not available.", 404);
    }
    const contentType = stored.contentType ?? frame.mimeType ?? "image/webp";
    return {
      bytes: stored.bytes,
      contentType,
      filename: `wordkeep-capture-${captureId}-frame-${frameId}.${extensionForImageContentType(contentType)}`,
    };
  }

  async update(id: string, input: UpdateCapture) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (input.textContent !== undefined) {
      if (existing.kind === "text") {
        if (!input.textContent || !input.textContent.trim()) {
          throw new AppError("TEXT_CONTENT_REQUIRED", "Text content is required.", 400);
        }
      } else if (input.textContent !== null) {
        throw new AppError("TEXT_CONTENT_UNSUPPORTED", "Only text captures have text content.", 400);
      }
    }
    if (input.subtitleStartMs !== undefined || input.subtitleEndMs !== undefined) {
      if (input.subtitleStartMs === undefined || input.subtitleEndMs === undefined) {
        throw new AppError("CAPTURE_TIMING_INCOMPLETE", "Send the cue start and end together.", 400);
      }
      if (input.subtitleEndMs <= input.subtitleStartMs) {
        throw new AppError("CAPTURE_TIMING_INVALID", "The cue end must be after its start.", 400);
      }
      if (existing.kind === "text" || (!isYouTubeUrl(existing.sourceUrl) && existing.sourceType?.trim().toLocaleLowerCase("en-US") !== "youtube")) {
        throw new AppError("CAPTURE_TIMING_UNSUPPORTED", "Only YouTube moments have editable cue timing.", 400);
      }
      if (existing.subtitleStartMs === null || existing.subtitleEndMs === null) {
        throw new AppError("CAPTURE_TIMING_MISSING", "This capture has no cue timing to edit.", 400);
      }
    }
    const touchesContent = Object.keys(input).some((key) => key !== "status");
    const effective: UpdateCapture = existing.status === "inbox" && input.status === undefined && touchesContent
      ? { ...input, status: "in_progress" }
      : { ...input };
    // OCR provenance follows Context edits. An unchanged autofilled value stays
    // `ocr`; editing it makes the text the owner's. Clearing any Context marks
    // the capture dismissed so the background job never fills it again.
    if (input.contextText !== undefined) {
      const previous = existing.contextText?.trim() ? existing.contextText : null;
      const next = input.contextText?.trim() ? input.contextText : null;
      if (next === null) {
        if (previous !== null) {
          effective.contextSource = null;
          if (existing.kind === "image") effective.ocrStatus = "dismissed";
        }
      } else if (next !== previous) {
        effective.contextSource = "manual";
        if (existing.kind === "image" && previous === null) effective.ocrStatus = "skipped";
      }
    }
    const capture = await this.repository.update(id, effective);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    return this.withImageUrl(capture);
  }

  async replaceImage(id: string, input: CaptureUpload): Promise<CaptureUploadResult> {
    const existing = await this.repository.findById(id);
    if (!existing) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (existing.kind !== "image") {
      throw new AppError("CAPTURE_CONTENT_UNSUPPORTED", "Only image captures can replace their image.", 400);
    }
    if ((existing.frameCount ?? 0) > 1) {
      throw new AppError("CAPTURE_CONTENT_MERGED", "Split this merged capture before replacing its image.", 409);
    }

    const { pdf, processed, contentHash } = await this.processImageUpload(input);
    const duplicate = await this.findDuplicate(contentHash, processed.contentHash, pdf);
    if (duplicate) {
      if (duplicate.id === id) return { ...duplicate, duplicate: true };
      throw duplicateCaptureError(duplicate.id);
    }

    const nextMediaVersion = Math.max(1, existing.mediaVersion ?? 1) + 1;
    const objectKey = captureReplacementObjectKey(id, nextMediaVersion, crypto.randomUUID());
    let replaced: ReplacedCaptureContent;
    try {
      await this.storage.put(objectKey, processed.display.bytes, {
        contentType: processed.display.mimeType,
      });
      try {
        const result = await this.repository.replaceCaptureImage(id, {
          objectKey,
          originalFilename: input.originalFilename,
          mimeType: processed.display.mimeType,
          byteSize: processed.display.bytes.byteLength,
          width: processed.display.width,
          height: processed.display.height,
          mediaVersion: nextMediaVersion,
          contentHash,
          pdfPageNumber: pdf?.pageNumber ?? null,
          pdfPageCount: pdf?.pageCount ?? null,
          pdfDocumentName: pdf?.documentName ?? null,
          pdfPageText: pdf?.pageText ?? null,
          pdfTextSpans: pdf?.textSpans ?? null,
          ocrStatus: pdf ? "skipped" : "pending",
        });
        if (result.kind === "not_found") {
          throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
        }
        if (result.kind === "unsupported") {
          throw new AppError("CAPTURE_CONTENT_UNSUPPORTED", "Only image captures can replace their image.", 400);
        }
        if (result.kind === "merged") {
          throw new AppError("CAPTURE_CONTENT_MERGED", "Split this merged capture before replacing its image.", 409);
        }
        if (result.kind === "duplicate") throw duplicateCaptureError(result.duplicate.id);
        replaced = result;
      } catch (error) {
        // Another replacement may have committed the same content hash while
        // this request was processing; report that capture instead of a 500.
        const concurrentDuplicate = await this.findDuplicate(contentHash, processed.contentHash, pdf).catch(() => null);
        if (concurrentDuplicate && concurrentDuplicate.id !== id) {
          throw duplicateCaptureError(concurrentDuplicate.id);
        }
        throw error;
      }
    } catch (error) {
      await this.cleanupUploadedObjects([objectKey]);
      throw error;
    }

    await deleteMediaObjects(replaced.deletionJobs, { storage: this.storage, repository: this.repository });
    return { ...replaced.capture, duplicate: false };
  }

  async clearContent(id: string) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (existing.kind === "moment") {
      throw new AppError("CAPTURE_CONTENT_UNSUPPORTED", "Only image and text captures have clearable content.", 400);
    }
    if (existing.kind === "image" && (existing.frameCount ?? 0) > 1) {
      throw new AppError("CAPTURE_CONTENT_MERGED", "Split this merged capture before clearing its content.", 409);
    }
    const result = await this.repository.clearCaptureContent(id);
    if (result.kind === "not_found") throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (result.kind === "unsupported") {
      throw new AppError("CAPTURE_CONTENT_UNSUPPORTED", "Only image and text captures have clearable content.", 400);
    }
    if (result.kind === "merged") {
      throw new AppError("CAPTURE_CONTENT_MERGED", "Split this merged capture before clearing its content.", 409);
    }
    await deleteMediaObjects(result.deletionJobs, { storage: this.storage, repository: this.repository });
    return { capture: await this.getById(id) };
  }

  async setSession(ids: string[], captureSessionId: string | null, sourceStrategy: "adopt_destination" | "preserve_current") {
    if (captureSessionId && !(await this.captureSessions?.findById(captureSessionId))) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    const count = await this.repository.setSession(ids, captureSessionId, sourceStrategy === "preserve_current" || captureSessionId === null);
    if (count !== ids.length) throw new AppError("CAPTURE_NOT_FOUND", "One or more captures were not found.", 404);
    await Promise.all(ids.map(async (id) => {
      const record = await this.repository.findById(id);
      if (record?.status === "inbox") await this.repository.update(id, { status: "in_progress" });
    }));
    return { updatedCount: count };
  }

  async deleteMany(ids: string[]) {
    const records = await Promise.all(ids.map((id) => this.repository.findById(id)));
    if (records.some((record) => !record)) throw new AppError("CAPTURE_NOT_FOUND", "One or more captures were not found.", 404);
    const jobs = await this.repository.deleteMany(ids);
    await deleteMediaObjects(jobs, { storage: this.storage, repository: this.repository });
    return { deletedCount: records.length };
  }
}

type PublicCaptureBase = {
  id: string;
  status: CaptureStatus;
  originalFilename: string | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  contextText: string | null;
  contextSource: CaptureWithCuration["contextSource"];
  frameStatus: CaptureWithCuration["frameStatus"];
  frameRequestedAt: Date | null;
  frameAttemptedAt: Date | null;
  frameError: string | null;
  ocrStatus: CaptureWithCuration["ocrStatus"];
  ocrText: string | null;
  ocrConfidence: number | null;
  ocrWeakWords: number | null;
  /** False after image/text content was cleared; metadata and encounters remain. */
  hasContent: boolean;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
  uploadedAt: Date;
  curatedAt: Date | null;
  updatedAt: Date;
  captureSessionId: string | null;
  sessionName: string | null;
  sourceOverrides: CaptureWithCuration["sourceOverrides"];
  /**
   * At least 1 for an image capture. A merged moment returns the number of
   * folded cues, while an unmerged moment returns 0 because it has no frames.
   */
  frameCount: number;
  /** Video import id and cue position when this capture comes from a video cue. */
  videoImportId: string | null;
  videoCuePosition: number | null;
  /** False when the source video disallows embedding; null when not a video cue. */
  playableInEmbed: boolean | null;
};

export type PublicImageCapture = PublicCaptureBase & {
  kind: "image";
  textContent: null;
  imageUrl: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  /** PDF page metadata; all null unless this image is a rendered PDF page. */
  pdfPageNumber: number | null;
  pdfPageCount: number | null;
  pdfDocumentName: string | null;
  pdfPageText: string | null;
  pdfTextSpans: PdfTextSpan[] | null;
};

export type PublicTextCapture = PublicCaptureBase & {
  kind: "text";
  textContent: string | null;
  imageUrl: null;
  mimeType: null;
  byteSize: null;
  width: null;
  height: null;
};

export type PublicMomentCapture = PublicCaptureBase & {
  kind: "moment";
  textContent: null;
  imageUrl: null;
  mimeType: null;
  byteSize: null;
  width: null;
  height: null;
};

export type PublicCapture = PublicImageCapture | PublicTextCapture | PublicMomentCapture;

const PDF_DOCUMENT_NAME_MAX_LENGTH = 500;
const PDF_PAGE_TEXT_MAX_LENGTH = 100_000;
const PDF_TEXT_SPAN_MAX_COUNT = 10_000;
const PDF_SPAN_TOLERANCE = 1e-6;

// PostgreSQL text/jsonb cannot store NUL bytes, which decoded PDF text runs
// occasionally contain; drop them instead of failing the whole page upload.
const stripNulCharacters = (value: string): string => value.replace(/\u0000/g, "");

function normalizePdfMetadata(pdf: PdfPageMetadata): PdfPageMetadata {
  const issues: Array<{ path: string; message: string }> = [];
  if (!Number.isInteger(pdf.pageNumber) || pdf.pageNumber < 1) {
    issues.push({ path: "pdfPageNumber", message: "PDF page number must be a positive integer." });
  }
  if (!Number.isInteger(pdf.pageCount) || pdf.pageCount < pdf.pageNumber) {
    issues.push({ path: "pdfPageCount", message: "PDF page count must be at least the page number." });
  }
  const documentName = stripNulCharacters(pdf.documentName).trim();
  if (!documentName || documentName.length > PDF_DOCUMENT_NAME_MAX_LENGTH) {
    issues.push({ path: "pdfDocumentName", message: "PDF document name is required." });
  }
  // Multipart encoding rewrites bare newlines to CRLF; store LF consistently.
  const pageText = stripNulCharacters(pdf.pageText).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (pageText.length > PDF_PAGE_TEXT_MAX_LENGTH) {
    issues.push({ path: "pdfPageText", message: "PDF page text is too long." });
  }
  const textSpans = Array.isArray(pdf.textSpans)
    ? pdf.textSpans.map(span => (span && typeof span.text === "string" ? { ...span, text: stripNulCharacters(span.text) } : span))
    : pdf.textSpans;
  if (!Array.isArray(textSpans) || textSpans.length > PDF_TEXT_SPAN_MAX_COUNT) {
    issues.push({ path: "pdfTextSpans", message: "PDF text spans are invalid." });
  } else {
    textSpans.forEach((span, index) => {
      const valid = Number.isFinite(span.x) && Number.isFinite(span.y)
        && Number.isFinite(span.width) && Number.isFinite(span.height)
        && span.x >= 0 && span.y >= 0 && span.width > 0 && span.height > 0
        && span.x + span.width <= 1 + PDF_SPAN_TOLERANCE
        && span.y + span.height <= 1 + PDF_SPAN_TOLERANCE
        && typeof span.text === "string" && span.text.length <= 2_000;
      if (!valid) issues.push({ path: `pdfTextSpans.${index}`, message: "PDF text span is outside the page." });
    });
  }
  if (issues.length > 0) {
    throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, issues);
  }
  return { ...pdf, documentName, pageText, textSpans };
}

function duplicateCaptureError(captureId: string): AppError {
  return new AppError(
    "DUPLICATE_CAPTURE",
    "This image is already saved in another capture.",
    409,
    [{ path: "captureId", message: captureId }],
  );
}

function extensionForImageContentType(contentType: string): string {
  switch (contentType.toLowerCase().split(";")[0]?.trim()) {
    case "image/jpeg": return "jpg";
    case "image/png": return "png";
    default: return "webp";
  }
}

function toPublicCapture(capture: CaptureWithCuration): PublicCapture {
  const base = {
    id: capture.id,
    status: capture.status,
    originalFilename: capture.originalFilename,
    subtitleStartMs: capture.subtitleStartMs ?? null,
    subtitleEndMs: capture.subtitleEndMs ?? null,
    contextText: capture.contextText,
    contextSource: capture.contextSource,
    frameStatus: capture.frameStatus ?? null,
    frameRequestedAt: capture.frameRequestedAt ?? null,
    frameAttemptedAt: capture.frameAttemptedAt ?? null,
    frameError: capture.frameError ?? null,
    ocrStatus: capture.ocrStatus,
    ocrText: capture.ocrText,
    ocrConfidence: capture.ocrConfidence,
    ocrWeakWords: capture.ocrWeakWords,
    hasContent: capture.kind === "image"
      ? capture.objectKey !== null
      : capture.kind === "text"
        ? capture.textContent !== null
        : false,
    translation: capture.translation,
    personalNote: capture.personalNote,
    sourceType: capture.sourceType,
    sourceTitle: capture.sourceTitle,
    sourceDetail: capture.sourceDetail,
    sourceUrl: capture.sourceUrl,
    encounteredAt: capture.encounteredAt,
    uploadedAt: capture.uploadedAt,
    curatedAt: capture.curatedAt,
    updatedAt: capture.updatedAt,
    captureSessionId: capture.captureSessionId,
    sessionName: capture.sessionName,
    sourceOverrides: capture.sourceOverrides,
    frameCount: capture.kind === "image"
      ? Math.max(1, capture.frameCount ?? 0)
      : capture.kind === "moment"
        ? capture.frameCount ?? 0
        : 1,
    videoImportId: capture.videoImportId ?? null,
    videoCuePosition: capture.videoCuePosition ?? null,
    playableInEmbed: capture.playableInEmbed ?? null,
  };
  if (capture.kind === "text") {
    return {
      ...base,
      kind: "text",
      textContent: capture.textContent,
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
  }
  if (capture.kind === "moment") {
    return {
      ...base,
      kind: "moment",
      textContent: null,
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
  }
  return {
    ...base,
    kind: "image",
    textContent: null,
    imageUrl: null,
    mimeType: capture.mimeType,
    byteSize: capture.byteSize,
    width: capture.width,
    height: capture.height,
    pdfPageNumber: capture.pdfPageNumber ?? null,
    pdfPageCount: capture.pdfPageCount ?? null,
    pdfDocumentName: capture.pdfDocumentName ?? null,
    pdfPageText: capture.pdfPageText ?? null,
    pdfTextSpans: capture.pdfTextSpans ?? null,
  };
}

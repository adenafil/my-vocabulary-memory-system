import { AppError } from "../../http/errors";
import type { ImageProcessor } from "../../infrastructure/image/image-processor";
import { imagePolicy } from "../../infrastructure/image/image-policy";
import { detectImageMimeType } from "../../infrastructure/image/image-signature";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { captureObjectKeys } from "../../infrastructure/storage/storage-keys";
import { decodeCaptureCursor, encodeCaptureCursor } from "./capture-cursor";
import type {
  CaptureRepository,
  CaptureStatus,
  CaptureWithCuration,
  DuplicateCapture,
  UpdateCapture,
} from "./capture.repository";
import type { EncounterRepository } from "../encounters/encounter.repository";
import type { CaptureSessionRepository } from "../capture-sessions/capture-session.repository";

export type CaptureUpload = {
  bytes: Uint8Array;
  contentType: string;
  originalFilename: string | null;
  uploadBatchId?: string | null;
  batchPosition?: number | null;
};

export type CaptureUploadResult = DuplicateCapture & { duplicate: boolean };

export class CaptureService {
  constructor(
    private readonly repository: CaptureRepository,
    private readonly storage: ObjectStorage,
    private readonly imageProcessor: ImageProcessor,
    private readonly temporaryUrlTtlSeconds: number,
    private readonly encounters?: EncounterRepository,
    private readonly captureSessions?: CaptureSessionRepository,
  ) {}

  async upload(input: CaptureUpload): Promise<CaptureUploadResult> {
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

    const processed = await this.imageProcessor.process(input.bytes);
    const duplicate = await this.repository.findByContentHash(processed.contentHash);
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
    const keys = captureObjectKeys(id);
    const attemptedKeys: string[] = [];

    try {
      attemptedKeys.push(keys.display);
      await this.storage.put(keys.display, processed.display.bytes, {
        contentType: processed.display.mimeType,
      });
      attemptedKeys.push(keys.thumbnail);
      await this.storage.put(keys.thumbnail, processed.thumbnail.bytes, {
        contentType: processed.thumbnail.mimeType,
      });

      const created = await this.repository.create({
        id,
        objectKey: keys.display,
        thumbnailObjectKey: keys.thumbnail,
        originalFilename: input.originalFilename,
        mimeType: processed.display.mimeType,
        byteSize: processed.display.bytes.byteLength,
        thumbnailByteSize: processed.thumbnail.bytes.byteLength,
        width: processed.display.width,
        height: processed.display.height,
        mediaVersion: imagePolicy.mediaVersion,
        contentHash: processed.contentHash,
        ...membership,
      });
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
      await Promise.allSettled(attemptedKeys.map((key) => this.storage.delete(key)));
      throw error;
    }
  }

  async list(input: { status?: CaptureStatus; limit: number; cursor?: string; captureSessionId?: string | null }) {
    const cursor = input.cursor ? decodeCaptureCursor(input.cursor) : undefined;
    const records = await this.repository.list({
      ...(input.status ? { status: input.status } : {}),
      limit: input.limit + 1,
      ...(cursor ? { cursor } : {}),
      ...(input.captureSessionId !== undefined ? { captureSessionId: input.captureSessionId } : {}),
    });
    const hasNextPage = records.length > input.limit;
    const page = records.slice(0, input.limit);
    const captures = await Promise.all(
      page.map(async (capture) => ({
        ...toPublicCapture(capture),
        thumbnailUrl: capture.thumbnailObjectKey
          ? await this.storage.createTemporaryReadUrl(
              capture.thumbnailObjectKey,
              this.temporaryUrlTtlSeconds,
            )
          : null,
      })),
    );
    const lastCapture = page.at(-1);
    return {
      captures,
      nextCursor: hasNextPage && lastCapture
        ? encodeCaptureCursor({ uploadedAt: lastCapture.uploadedAt, id: lastCapture.id, ...(input.captureSessionId && lastCapture.batchCreatedAt ? { batchCreatedAt: lastCapture.batchCreatedAt, ...(lastCapture.batchPosition != null ? { batchPosition: lastCapture.batchPosition } : {}) } : {}) })
        : null,
    };
  }

  async counts(input?: { captureSessionId?: string | null }) {
    const byStatus = await this.repository.countByStatus(input);
    return { byStatus, total: Object.values(byStatus).reduce((sum, count) => sum + count, 0) };
  }

  async getById(id: string) {
    const capture = await this.repository.findById(id);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const encounters = this.encounters ? await this.encounters.listByCapture(id) : [];
    return {
      ...toPublicCapture(capture),
      imageUrl: await this.storage.createTemporaryReadUrl(
        capture.objectKey,
        this.temporaryUrlTtlSeconds,
      ),
      encounters,
    };
  }


  async update(id: string, input: UpdateCapture) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    const touchesContent = Object.keys(input).some((key) => key !== "status");
    const effective: UpdateCapture = existing.status === "inbox" && input.status === undefined && touchesContent
      ? { ...input, status: "in_progress" }
      : input;
    const capture = await this.repository.update(id, effective);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    return toPublicCapture(capture);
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
    const completed: string[] = [];
    await Promise.all(jobs.map(async (job) => {
      try { await this.storage.delete(job.objectKey); completed.push(job.jobId); }
      catch (error) { await this.repository.failDeletionJob(job.jobId, error instanceof Error ? error.message : "Unknown storage error"); }
    }));
    await this.repository.completeDeletionJobs(completed);
    return { deletedCount: records.length };
  }
}

function toPublicCapture(capture: CaptureWithCuration) {
  return {
    id: capture.id,
    status: capture.status,
    originalFilename: capture.originalFilename,
    mimeType: capture.mimeType,
    byteSize: capture.byteSize,
    width: capture.width,
    height: capture.height,
    contextText: capture.contextText,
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
  };
}

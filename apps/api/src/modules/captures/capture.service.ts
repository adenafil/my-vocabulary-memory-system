import { AppError } from "../../http/errors";
import type { ImageProcessor } from "../../infrastructure/image/image-processor";
import { imagePolicy } from "../../infrastructure/image/image-policy";
import { detectImageMimeType } from "../../infrastructure/image/image-signature";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { captureObjectKeys } from "../../infrastructure/storage/storage-keys";
import { decodeCaptureCursor, encodeCaptureCursor } from "./capture-cursor";
import type {
  CaptureRecord,
  CaptureRepository,
  CaptureStatus,
  CaptureWithCuration,
  UpdateCapture,
} from "./capture.repository";
import type { EncounterRepository } from "../encounters/encounter.repository";

export type CaptureUpload = {
  bytes: Uint8Array;
  contentType: string;
  originalFilename: string | null;
};

export class CaptureService {
  constructor(
    private readonly repository: CaptureRepository,
    private readonly storage: ObjectStorage,
    private readonly imageProcessor: ImageProcessor,
    private readonly temporaryUrlTtlSeconds: number,
    private readonly encounters?: EncounterRepository,
  ) {}

  async upload(input: CaptureUpload): Promise<CaptureRecord> {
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

      return await this.repository.create({
        id,
        objectKey: keys.display,
        thumbnailObjectKey: keys.thumbnail,
        originalFilename: input.originalFilename,
        mimeType: processed.display.mimeType,
        byteSize: processed.display.bytes.byteLength,
        width: processed.display.width,
        height: processed.display.height,
        contentHash: processed.contentHash,
      });
    } catch (error) {
      await Promise.allSettled(attemptedKeys.map((key) => this.storage.delete(key)));
      throw error;
    }
  }

  async list(input: { status: CaptureStatus; limit: number; cursor?: string }) {
    const cursor = input.cursor ? decodeCaptureCursor(input.cursor) : undefined;
    const records = await this.repository.list({
      status: input.status,
      limit: input.limit + 1,
      ...(cursor ? { cursor } : {}),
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
        ? encodeCaptureCursor({ uploadedAt: lastCapture.uploadedAt, id: lastCapture.id })
        : null,
    };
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
    const capture = await this.repository.update(id, input);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    return toPublicCapture(capture);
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
  };
}

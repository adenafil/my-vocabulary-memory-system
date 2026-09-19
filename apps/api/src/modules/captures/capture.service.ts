import { AppError } from "../../http/errors";
import type { ImageProcessor } from "../../infrastructure/image/image-processor";
import { imagePolicy } from "../../infrastructure/image/image-policy";
import { detectImageMimeType } from "../../infrastructure/image/image-signature";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { captureObjectKeys } from "../../infrastructure/storage/storage-keys";
import type { CaptureRecord, CaptureRepository } from "./capture.repository";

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
}

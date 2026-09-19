import type { Database } from "../../db/client";
import { captures } from "../../db/schema";

export type NewCapture = {
  id: string;
  objectKey: string;
  thumbnailObjectKey: string;
  originalFilename: string | null;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  contentHash: string;
};

export type CaptureRecord = NewCapture & {
  status: "inbox" | "in_progress" | "curated" | "archived";
  uploadedAt: Date;
};

export interface CaptureRepository {
  create(input: NewCapture): Promise<CaptureRecord>;
}

export class DrizzleCaptureRepository implements CaptureRepository {
  constructor(private readonly db: Database) {}

  async create(input: NewCapture): Promise<CaptureRecord> {
    const [capture] = await this.db
      .insert(captures)
      .values(input)
      .returning({
        id: captures.id,
        status: captures.status,
        objectKey: captures.objectKey,
        thumbnailObjectKey: captures.thumbnailObjectKey,
        originalFilename: captures.originalFilename,
        mimeType: captures.mimeType,
        byteSize: captures.byteSize,
        width: captures.width,
        height: captures.height,
        contentHash: captures.contentHash,
        uploadedAt: captures.uploadedAt,
      });

    if (!capture || !capture.thumbnailObjectKey || !capture.contentHash) {
      throw new Error("Capture insert did not return the created record.");
    }
    return { ...capture, thumbnailObjectKey: capture.thumbnailObjectKey, contentHash: capture.contentHash };
  }
}

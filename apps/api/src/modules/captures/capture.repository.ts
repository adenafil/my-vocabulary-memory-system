import { and, desc, eq, lt, or } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures } from "../../db/schema";
import type { captureStatusValues } from "../../db/schema";

export type CaptureStatus = (typeof captureStatusValues)[number];

export type CaptureCursor = {
  uploadedAt: Date;
  id: string;
};

export type ListCapturesInput = {
  status: CaptureStatus;
  limit: number;
  cursor?: CaptureCursor;
};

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
  status: CaptureStatus;
  uploadedAt: Date;
  updatedAt: Date;
};

export type CaptureWithCuration = Omit<CaptureRecord, "thumbnailObjectKey" | "contentHash"> & {
  thumbnailObjectKey: string | null;
  contentHash: string | null;
  contextText: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
  curatedAt: Date | null;
};

export interface CaptureRepository {
  create(input: NewCapture): Promise<CaptureRecord>;
  list(input: ListCapturesInput): Promise<CaptureWithCuration[]>;
  findById(id: string): Promise<CaptureWithCuration | null>;
  update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null>;
}

export type UpdateCapture = Partial<{
  status: CaptureStatus;
  contextText: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
}>;

const captureSelection = {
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
  contextText: captures.contextText,
  translation: captures.translation,
  personalNote: captures.personalNote,
  sourceType: captures.sourceType,
  sourceTitle: captures.sourceTitle,
  sourceDetail: captures.sourceDetail,
  sourceUrl: captures.sourceUrl,
  encounteredAt: captures.encounteredAt,
  uploadedAt: captures.uploadedAt,
  curatedAt: captures.curatedAt,
  updatedAt: captures.updatedAt,
};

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
        updatedAt: captures.updatedAt,
      });

    if (!capture || !capture.thumbnailObjectKey || !capture.contentHash) {
      throw new Error("Capture insert did not return the created record.");
    }
    return { ...capture, thumbnailObjectKey: capture.thumbnailObjectKey, contentHash: capture.contentHash };
  }

  async list(input: ListCapturesInput): Promise<CaptureWithCuration[]> {
    const cursorCondition = input.cursor
      ? or(
          lt(captures.uploadedAt, input.cursor.uploadedAt),
          and(
            eq(captures.uploadedAt, input.cursor.uploadedAt),
            lt(captures.id, input.cursor.id),
          ),
        )
      : undefined;

    const records = await this.db
      .select(captureSelection)
      .from(captures)
      .where(and(eq(captures.status, input.status), cursorCondition))
      .orderBy(desc(captures.uploadedAt), desc(captures.id))
      .limit(input.limit);
    return records;
  }

  async findById(id: string): Promise<CaptureWithCuration | null> {
    const [record] = await this.db
      .select(captureSelection)
      .from(captures)
      .where(eq(captures.id, id))
      .limit(1);
    return record ?? null;
  }


  async update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null> {
    const statusDates = input.status === "curated"
      ? { curatedAt: new Date() }
      : input.status
        ? { curatedAt: null }
        : {};
    const [record] = await this.db
      .update(captures)
      .set({ ...input, ...statusDates, updatedAt: new Date() })
      .where(eq(captures.id, id))
      .returning(captureSelection);
    return record ?? null;
  }
}

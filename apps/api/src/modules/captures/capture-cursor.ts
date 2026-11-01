import { z } from "zod";
import { AppError } from "../../http/errors";
import type { CaptureCursor } from "./capture.repository";
import { CAPTURE_SEARCH_MAX_LENGTH } from "./capture-search";

const cursorPayloadSchema = z.strictObject({
  uploadedAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
  v: z.number().int().optional(),
  uploadBatchId: z.uuid().optional(),
  batchCreatedAt: z.iso.datetime({ offset: true }).optional(),
  batchPosition: z.number().int().nonnegative().optional(),
  sort: z.enum(["default", "oldest", "newest", "random"]).optional(),
  seed: z.string().min(1).max(100).optional(),
  query: z.string().min(1).max(CAPTURE_SEARCH_MAX_LENGTH).optional(),
});

/** Version of the unfiltered-Inbox default ordering (story order). */
export const INBOX_DEFAULT_CURSOR_VERSION = 2;

export function encodeCaptureCursor(cursor: CaptureCursor): string {
  return Buffer.from(
    JSON.stringify({ uploadedAt: cursor.uploadedAt.toISOString(), id: cursor.id, ...(cursor.v !== undefined ? { v: cursor.v } : {}), ...(cursor.uploadBatchId ? { uploadBatchId: cursor.uploadBatchId } : {}), ...(cursor.batchCreatedAt ? { batchCreatedAt: cursor.batchCreatedAt.toISOString() } : {}), ...(cursor.batchPosition !== undefined ? { batchPosition: cursor.batchPosition } : {}), ...(cursor.sort && cursor.sort !== "default" ? { sort: cursor.sort } : {}), ...(cursor.seed ? { seed: cursor.seed } : {}), ...(cursor.query ? { query: cursor.query } : {}) }),
  ).toString("base64url");
}

export function decodeCaptureCursor(cursor: string): CaptureCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    return { uploadedAt: new Date(parsed.data.uploadedAt), id: parsed.data.id, ...(parsed.data.v !== undefined ? { v: parsed.data.v } : {}), ...(parsed.data.uploadBatchId ? { uploadBatchId: parsed.data.uploadBatchId } : {}), ...(parsed.data.batchCreatedAt ? { batchCreatedAt: new Date(parsed.data.batchCreatedAt) } : {}), ...(parsed.data.batchPosition !== undefined ? { batchPosition: parsed.data.batchPosition } : {}), ...(parsed.data.sort ? { sort: parsed.data.sort } : {}), ...(parsed.data.seed ? { seed: parsed.data.seed } : {}), ...(parsed.data.query ? { query: parsed.data.query } : {}) };
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Request contains invalid fields.",
      400,
      [{ path: "cursor", message: "Cursor is invalid." }],
    );
  }
}

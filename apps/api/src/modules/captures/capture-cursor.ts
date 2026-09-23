import { z } from "zod";
import { AppError } from "../../http/errors";
import type { CaptureCursor } from "./capture.repository";

const cursorPayloadSchema = z.strictObject({
  uploadedAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
  batchCreatedAt: z.iso.datetime({ offset: true }).optional(),
  batchPosition: z.number().int().nonnegative().optional(),
  sort: z.enum(["default", "oldest", "newest", "random"]).optional(),
  seed: z.string().min(1).max(100).optional(),
});

export function encodeCaptureCursor(cursor: CaptureCursor): string {
  return Buffer.from(
    JSON.stringify({ uploadedAt: cursor.uploadedAt.toISOString(), id: cursor.id, ...(cursor.batchCreatedAt ? { batchCreatedAt: cursor.batchCreatedAt.toISOString() } : {}), ...(cursor.batchPosition !== undefined ? { batchPosition: cursor.batchPosition } : {}), ...(cursor.sort && cursor.sort !== "default" ? { sort: cursor.sort } : {}), ...(cursor.seed ? { seed: cursor.seed } : {}) }),
  ).toString("base64url");
}

export function decodeCaptureCursor(cursor: string): CaptureCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    return { uploadedAt: new Date(parsed.data.uploadedAt), id: parsed.data.id, ...(parsed.data.batchCreatedAt ? { batchCreatedAt: new Date(parsed.data.batchCreatedAt) } : {}), ...(parsed.data.batchPosition !== undefined ? { batchPosition: parsed.data.batchPosition } : {}), ...(parsed.data.sort ? { sort: parsed.data.sort } : {}), ...(parsed.data.seed ? { seed: parsed.data.seed } : {}) };
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Request contains invalid fields.",
      400,
      [{ path: "cursor", message: "Cursor is invalid." }],
    );
  }
}

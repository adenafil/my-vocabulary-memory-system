import { z } from "zod";
import { AppError } from "../../http/errors";
import type { CaptureCursor } from "./capture.repository";

const cursorPayloadSchema = z.strictObject({
  uploadedAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

export function encodeCaptureCursor(cursor: CaptureCursor): string {
  return Buffer.from(
    JSON.stringify({ uploadedAt: cursor.uploadedAt.toISOString(), id: cursor.id }),
  ).toString("base64url");
}

export function decodeCaptureCursor(cursor: string): CaptureCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    return { uploadedAt: new Date(parsed.data.uploadedAt), id: parsed.data.id };
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Request contains invalid fields.",
      400,
      [{ path: "cursor", message: "Cursor is invalid." }],
    );
  }
}

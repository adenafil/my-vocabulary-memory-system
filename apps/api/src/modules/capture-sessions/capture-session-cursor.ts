import { z } from "zod";
import { AppError } from "../../http/errors";

const cursorPayloadSchema = z.strictObject({
  pinnedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  updatedAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

export type SessionListCursor = { pinnedAt: Date | null; updatedAt: Date; id: string };

export function encodeSessionListCursor(cursor: SessionListCursor): string {
  return Buffer.from(
    JSON.stringify({ pinnedAt: cursor.pinnedAt?.toISOString() ?? null, updatedAt: cursor.updatedAt.toISOString(), id: cursor.id }),
  ).toString("base64url");
}

export function decodeSessionListCursor(cursor: string): SessionListCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    return {
      pinnedAt: parsed.data.pinnedAt ? new Date(parsed.data.pinnedAt) : null,
      updatedAt: new Date(parsed.data.updatedAt),
      id: parsed.data.id,
    };
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Request contains invalid fields.",
      400,
      [{ path: "cursor", message: "Cursor is invalid." }],
    );
  }
}

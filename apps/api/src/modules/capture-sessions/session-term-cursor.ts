import { z } from "zod";
import { AppError } from "../../http/errors";
import type { SessionTermSort } from "./session-term.repository";

export type SessionTermCursor = {
  sort: SessionTermSort;
  /** The text search the cursor belongs to, so a changed search never reuses a stale position. */
  query?: string | undefined;
  /** Alpha sort keys. Rows of the same term stay together. */
  canonicalForm?: string | undefined;
  partOfSpeech?: string | undefined;
  termId?: string | undefined;
  /** Encounter timestamp truncated to milliseconds, matching the cursor payload. */
  createdAt: Date;
  id: string;
};

const cursorPayloadSchema = z.strictObject({
  sort: z.enum(["recent", "alpha"]),
  q: z.string().trim().min(1).max(200).optional(),
  canonicalForm: z.string().min(1).max(200).optional(),
  partOfSpeech: z.string().max(100).optional(),
  termId: z.string().min(1).max(200).optional(),
  createdAt: z.iso.datetime({ offset: true }),
  id: z.string().min(1).max(200),
});

function invalidCursor(): AppError {
  return new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
    { path: "cursor", message: "Cursor is invalid." },
  ]);
}

export function encodeSessionTermCursor(cursor: SessionTermCursor): string {
  const payload: Record<string, unknown> = {
    sort: cursor.sort,
    createdAt: cursor.createdAt.toISOString(),
    id: cursor.id,
  };
  if (cursor.query) payload["q"] = cursor.query;
  if (cursor.sort === "alpha") {
    payload["canonicalForm"] = cursor.canonicalForm;
    payload["partOfSpeech"] = cursor.partOfSpeech;
    payload["termId"] = cursor.termId;
  }
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeSessionTermCursor(cursor: string): SessionTermCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    const data = parsed.data;
    const decoded: SessionTermCursor = {
      sort: data.sort,
      createdAt: new Date(data.createdAt),
      id: data.id,
    };
    if (data.q) decoded.query = data.q;
    if (data.sort === "alpha") {
      // A cursor from a recent page cannot name an alpha position, and a
      // hand-made cursor must not silently skip rows by omitting a key.
      if (data.canonicalForm === undefined || data.partOfSpeech === undefined || data.termId === undefined) {
        throw new Error("Alpha cursor is missing its term keys.");
      }
      decoded.canonicalForm = data.canonicalForm;
      decoded.partOfSpeech = data.partOfSpeech;
      decoded.termId = data.termId;
    }
    if (Number.isNaN(decoded.createdAt.getTime())) throw new Error("Invalid cursor timestamp.");
    return decoded;
  } catch {
    throw invalidCursor();
  }
}

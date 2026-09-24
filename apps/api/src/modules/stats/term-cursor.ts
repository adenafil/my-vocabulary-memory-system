import { z } from "zod";
import { AppError } from "../../http/errors";
import type { TermSort } from "./stats.service";

export type TermCursor = {
  sort: TermSort;
  seed?: string;
  termId: string;
  revision: number;
  encounterCount?: number;
  lastSeen?: Date | null;
  canonicalForm?: string;
  partOfSpeech?: string;
  randomKey?: string;
};

const cursorPayloadSchema = z.strictObject({
  sort: z.enum(["frequent", "recent", "alpha", "random"]),
  seed: z.string().trim().min(1).max(64).optional(),
  termId: z.string().min(1).max(200),
  revision: z.number().int().nonnegative(),
  encounterCount: z.number().int().nonnegative().optional(),
  lastSeen: z.union([z.iso.datetime({ offset: true }), z.null()]).optional(),
  canonicalForm: z.string().min(1).max(200).optional(),
  partOfSpeech: z.string().max(100).optional(),
  randomKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
});

function invalidCursor(): AppError {
  return new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
    { path: "cursor", message: "Cursor is invalid." },
  ]);
}

export function encodeTermCursor(cursor: TermCursor): string {
  const payload: Record<string, unknown> = {
    sort: cursor.sort,
    termId: cursor.termId,
    revision: cursor.revision,
  };
  if (cursor.seed) payload["seed"] = cursor.seed;
  if (cursor.encounterCount !== undefined) payload["encounterCount"] = cursor.encounterCount;
  if (cursor.lastSeen !== undefined) payload["lastSeen"] = cursor.lastSeen ? cursor.lastSeen.toISOString() : null;
  if (cursor.canonicalForm !== undefined) payload["canonicalForm"] = cursor.canonicalForm;
  if (cursor.partOfSpeech !== undefined) payload["partOfSpeech"] = cursor.partOfSpeech;
  if (cursor.randomKey !== undefined) payload["randomKey"] = cursor.randomKey;
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeTermCursor(cursor: string): TermCursor {
  try {
    const payload: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid cursor payload.");
    const data = parsed.data;
    const decoded: TermCursor = {
      sort: data.sort,
      termId: data.termId,
      revision: data.revision,
    };
    if (data.seed) decoded.seed = data.seed;
    if (data.encounterCount !== undefined) decoded.encounterCount = data.encounterCount;
    if (data.lastSeen !== undefined) decoded.lastSeen = data.lastSeen ? new Date(data.lastSeen) : null;
    if (data.canonicalForm !== undefined) decoded.canonicalForm = data.canonicalForm;
    if (data.partOfSpeech !== undefined) decoded.partOfSpeech = data.partOfSpeech;
    if (data.randomKey !== undefined) decoded.randomKey = data.randomKey;

    // Each sort requires its tie-breaker keys to be present, otherwise a
    // cursor from another sort (or a hand-made one) could silently skip rows.
    const required: Array<keyof TermCursor> =
      data.sort === "frequent"
        ? ["termId", "encounterCount", "canonicalForm", "partOfSpeech"]
        : data.sort === "recent"
          ? ["termId", "lastSeen", "canonicalForm", "partOfSpeech"]
          : data.sort === "alpha"
            ? ["termId", "canonicalForm", "partOfSpeech"]
            : ["termId", "randomKey"];
    for (const key of required) {
      if (decoded[key] === undefined) throw new Error(`Missing cursor key: ${key}.`);
    }
    if (decoded.lastSeen instanceof Date && Number.isNaN(decoded.lastSeen.getTime())) {
      throw new Error("Invalid cursor timestamp.");
    }
    return decoded;
  } catch {
    throw invalidCursor();
  }
}

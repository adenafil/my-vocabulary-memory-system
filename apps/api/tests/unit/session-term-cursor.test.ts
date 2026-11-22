import { describe, expect, test } from "bun:test";
import { AppError } from "../../src/http/errors";
import { decodeSessionTermCursor, encodeSessionTermCursor } from "../../src/modules/capture-sessions/session-term-cursor";

const createdAt = new Date("2026-09-19T12:34:56.789Z");
const id = crypto.randomUUID();

describe("session term cursor", () => {
  test("round-trips a recent position", () => {
    const encoded = encodeSessionTermCursor({ sort: "recent", createdAt, id });
    expect(decodeSessionTermCursor(encoded)).toEqual({ sort: "recent", createdAt, id });
  });

  test("round-trips an alpha position with its term keys", () => {
    const cursor = {
      sort: "alpha" as const,
      query: "alpha",
      canonicalForm: "alpha",
      partOfSpeech: "noun",
      termId: crypto.randomUUID(),
      createdAt,
      id,
    };
    expect(decodeSessionTermCursor(encodeSessionTermCursor(cursor))).toEqual(cursor);
  });

  test("carries an empty part of speech, which is the schema default", () => {
    const cursor = {
      sort: "alpha" as const,
      canonicalForm: "beta",
      partOfSpeech: "",
      termId: crypto.randomUUID(),
      createdAt,
      id,
    };
    expect(decodeSessionTermCursor(encodeSessionTermCursor(cursor))).toEqual(cursor);
  });

  test("rejects malformed cursors", () => {
    expect(() => decodeSessionTermCursor("not a cursor")).toThrow(AppError);
    expect(() => decodeSessionTermCursor(Buffer.from(JSON.stringify({ sort: "recent" })).toString("base64url"))).toThrow(AppError);
  });

  test("rejects an alpha cursor without term keys", () => {
    const encoded = Buffer.from(JSON.stringify({
      sort: "alpha",
      createdAt: createdAt.toISOString(),
      id,
    })).toString("base64url");
    expect(() => decodeSessionTermCursor(encoded)).toThrow(AppError);
  });
});

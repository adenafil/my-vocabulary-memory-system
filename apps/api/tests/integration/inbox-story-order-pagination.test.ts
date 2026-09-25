import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { decodeCaptureCursor, encodeCaptureCursor, INBOX_DEFAULT_CURSOR_VERSION } from "../../src/modules/captures/capture-cursor";
import { DrizzleCaptureRepository, type CaptureCursor } from "../../src/modules/captures/capture.repository";
import { DrizzleCaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

async function walkInboxIds(
  repository: DrizzleCaptureRepository,
  limit: number,
): Promise<string[]> {
  const ids: string[] = [];
  let encoded: string | undefined;
  for (;;) {
    const rows = await repository.list({
      status: "inbox",
      limit: limit + 1,
      ...(encoded ? { cursor: decodeCaptureCursor(encoded) } : {}),
    });
    const page = rows.slice(0, limit);
    ids.push(...page.map((row) => row.id));
    if (rows.length <= limit) break;
    const last = page.at(-1)!;
    const cursor: CaptureCursor = {
      uploadedAt: last.uploadedAt,
      id: last.id,
      v: INBOX_DEFAULT_CURSOR_VERSION,
      ...(last.uploadBatchId ? { uploadBatchId: last.uploadBatchId } : {}),
      ...(last.batchCreatedAt
        ? { batchCreatedAt: last.batchCreatedAt, ...(last.batchPosition != null ? { batchPosition: last.batchPosition } : {}) }
        : {}),
    };
    encoded = encodeCaptureCursor(cursor);
  }
  return ids;
}

integrationTest("paginates inbox story order without interleaving same-millisecond batches", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);

  const batchOneId = crypto.randomUUID();
  const batchTwoId = crypto.randomUUID();
  const perBatch = 5;
  const batchOneIds = Array.from({ length: perBatch }, () => crypto.randomUUID());
  const batchTwoIds = Array.from({ length: perBatch }, () => crypto.randomUUID());
  const looseNewId = crypto.randomUUID();
  const looseMicroId = crypto.randomUUID();
  const looseOldId = crypto.randomUUID();
  const allIds = [...batchOneIds, ...batchTwoIds, looseNewId, looseMicroId, looseOldId];
  const batchBase = new Date("2099-01-01T00:00:00.000Z");

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureUploadBatches).values([
      { id: batchOneId, captureSessionId: null, expectedCount: perBatch },
      { id: batchTwoId, captureSessionId: null, expectedCount: perBatch },
    ]);
    // Force both batches into the same truncated millisecond so only the
    // batch id can keep the two stories apart.
    await db.execute(sql`UPDATE "capture_upload_batches" SET "created_at" = '2099-01-01 00:00:00.000000+00' WHERE "id" IN (${batchOneId}, ${batchTwoId})`);
    const scrambledAt = (index: number) => new Date(batchBase.getTime() + (perBatch - 1 - index) * 1_000);
    await db.insert(schema.captures).values([
      ...batchOneIds.map((id, index) => ({
        id,
        status: "inbox" as const,
        objectKey: `captures/test/${id}/display.webp`,
        thumbnailObjectKey: `captures/test/${id}/thumbnail.webp`,
        originalFilename: `${id}.jpeg`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${id}`,
        uploadBatchId: batchOneId,
        batchPosition: index,
        uploadedAt: scrambledAt(index),
      })),
      ...batchTwoIds.map((id, index) => ({
        id,
        status: "inbox" as const,
        objectKey: `captures/test/${id}/display.webp`,
        thumbnailObjectKey: `captures/test/${id}/thumbnail.webp`,
        originalFilename: `${id}.jpeg`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${id}`,
        uploadBatchId: batchTwoId,
        batchPosition: index,
        uploadedAt: scrambledAt(index),
      })),
      {
        id: looseNewId,
        status: "inbox" as const,
        objectKey: `captures/test/${looseNewId}/display.webp`,
        thumbnailObjectKey: `captures/test/${looseNewId}/thumbnail.webp`,
        originalFilename: `${looseNewId}.jpeg`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${looseNewId}`,
        uploadedAt: new Date("2099-09-19T12:00:00.000Z"),
      },
      {
        id: looseMicroId,
        status: "inbox" as const,
        objectKey: `captures/test/${looseMicroId}/display.webp`,
        thumbnailObjectKey: `captures/test/${looseMicroId}/thumbnail.webp`,
        originalFilename: `${looseMicroId}.jpeg`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${looseMicroId}`,
        uploadedAt: new Date("2099-06-01T12:00:00.000Z"),
      },
      {
        id: looseOldId,
        status: "inbox" as const,
        objectKey: `captures/test/${looseOldId}/display.webp`,
        thumbnailObjectKey: `captures/test/${looseOldId}/thumbnail.webp`,
        originalFilename: `${looseOldId}.jpeg`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${looseOldId}`,
        uploadedAt: new Date("2098-06-01T12:00:00.000Z"),
      },
    ]);
    // Sub-millisecond upload time must not duplicate or drop the row across
    // cursor boundaries.
    await db.execute(sql`UPDATE "captures" SET "uploaded_at" = '2099-06-01 12:00:00.000789+00' WHERE "id" = ${looseMicroId}`);

    // Batches share one truncated millisecond; uuid order decides between them.
    const [firstBatch, secondBatch] = [batchOneId, batchTwoId].sort();
    const firstIds = firstBatch === batchOneId ? batchOneIds : batchTwoIds;
    const secondIds = secondBatch === batchTwoId ? batchTwoIds : batchOneIds;
    // The shared test database can hold stray inbox rows from other runs;
    // scope every assertion to this test's own ids.
    const owned = (ids: string[]) => ids.filter(id => (allIds as string[]).includes(id));
    const expected = [looseNewId, looseMicroId, ...firstIds, ...secondIds, looseOldId];

    const firstWalk = owned(await walkInboxIds(repository, 4));
    expect(firstWalk).toHaveLength(allIds.length);
    expect(new Set(firstWalk).size).toBe(allIds.length);
    expect(firstWalk).toEqual(expected);
    expect(owned(await walkInboxIds(repository, 4))).toEqual(firstWalk);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, allIds));
    await db.delete(schema.captureUploadBatches).where(inArray(schema.captureUploadBatches.id, [batchOneId, batchTwoId]));
    await client.close();
  }
});

integrationTest("detaching a session keeps the uploaded screenshot story order", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const sessions = new DrizzleCaptureSessionRepository(db);

  const sessionId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const ids: string[] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const batchAt = new Date("2099-03-01T00:00:00.000Z");
  // Upload finishes out of story order: position 1 last, position 2 before it.
  const uploadOffsets = [1_000, 3_000, 2_000];

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values({ id: sessionId, name: "Detach story order" });
    await db.insert(schema.captureUploadBatches).values({ id: batchId, captureSessionId: sessionId, expectedCount: ids.length });
    await db.execute(sql`UPDATE "capture_upload_batches" SET "created_at" = '2099-03-01 00:00:00.000000+00' WHERE "id" = ${batchId}`);
    await db.insert(schema.captures).values(ids.map((id, index) => ({
      id,
      status: "inbox" as const,
      objectKey: `captures/test/${id}/display.webp`,
      thumbnailObjectKey: `captures/test/${id}/thumbnail.webp`,
      originalFilename: `${id}.jpeg`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${id}`,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      batchPosition: index,
      uploadedAt: new Date(batchAt.getTime() + uploadOffsets[index]!),
    })));

    // Detaching keeps the captures in the Inbox. The batch must survive so the
    // confirmed story order is not replaced by upload-completion order.
    expect(await sessions.delete(sessionId, "detach")).toEqual([]);

    const rows = await repository.list({ status: "inbox", limit: 50 });
    const owned = rows.filter(row => ids.includes(row.id));
    expect(owned.map(row => row.id)).toEqual(ids);
    expect(owned.every(row => row.batchCreatedAt !== null && row.uploadBatchId === batchId)).toBe(true);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, ids));
    await db.delete(schema.captureUploadBatches).where(inArray(schema.captureUploadBatches.id, [batchId]));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, [sessionId]));
    await client.close();
  }
});

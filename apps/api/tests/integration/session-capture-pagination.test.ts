import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { decodeCaptureCursor, encodeCaptureCursor } from "../../src/modules/captures/capture-cursor";
import { DrizzleCaptureRepository, type CaptureCursor, type CaptureStatus } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

async function walkIds(
  repository: DrizzleCaptureRepository,
  args: { captureSessionId: string; status?: CaptureStatus },
  limit: number,
): Promise<string[]> {
  const ids: string[] = [];
  let encoded: string | undefined;
  for (;;) {
    const rows = await repository.list({
      ...args,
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
      ...(last.batchCreatedAt
        ? { batchCreatedAt: last.batchCreatedAt, ...(last.batchPosition != null ? { batchPosition: last.batchPosition } : {}) }
        : {}),
    };
    encoded = encodeCaptureCursor(cursor);
  }
  return ids;
}

integrationTest("paginates session captures without duplicates across batch and batch-less rows", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);

  const sessionId = crypto.randomUUID();
  const batchOneId = crypto.randomUUID();
  const batchTwoId = crypto.randomUUID();
  const batchOneIds = Array.from({ length: 25 }, () => crypto.randomUUID());
  const batchTwoIds = Array.from({ length: 25 }, () => crypto.randomUUID());
  const looseIds = Array.from({ length: 5 }, () => crypto.randomUUID());
  const allIds = [...batchOneIds, ...batchTwoIds, ...looseIds];
  const uploadedAt = new Date("2099-09-19T12:00:00.000Z");

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values({ id: sessionId, name: "Pagination session" });
    await db.insert(schema.captureUploadBatches).values([
      { id: batchOneId, captureSessionId: sessionId, expectedCount: batchOneIds.length },
      { id: batchTwoId, captureSessionId: sessionId, expectedCount: batchTwoIds.length },
    ]);
    // Push both batches into microsecond precision, which used to make the
    // millisecond cursor overlap rows between pages. Keep them a second apart
    // so batch order itself stays deterministic after truncation.
    await db.execute(sql`UPDATE "capture_upload_batches" SET "created_at" = '2099-01-01 00:00:00.000123+00' WHERE "id" = ${batchOneId}`);
    await db.execute(sql`UPDATE "capture_upload_batches" SET "created_at" = '2099-01-01 00:00:01.000456+00' WHERE "id" = ${batchTwoId}`);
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
        captureSessionId: sessionId,
        uploadBatchId: batchOneId,
        batchPosition: index,
        uploadedAt,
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
        captureSessionId: sessionId,
        uploadBatchId: batchTwoId,
        batchPosition: index,
        uploadedAt,
      })),
      // Captures moved into the session manually have no upload batch.
      ...looseIds.map((id, index) => ({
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
        uploadedAt: new Date(uploadedAt.getTime() + (index + 1) * 1_000),
      })),
    ]);

    const firstWalk = await walkIds(repository, { captureSessionId: sessionId }, 20);
    expect(firstWalk).toHaveLength(allIds.length);
    expect(new Set(firstWalk).size).toBe(allIds.length);
    expect(firstWalk).toEqual(allIds);

    const secondWalk = await walkIds(repository, { captureSessionId: sessionId }, 20);
    expect(secondWalk).toEqual(firstWalk);

    await repository.update(looseIds[0]!, { status: "curated" });
    await repository.update(looseIds[1]!, { status: "curated" });
    const curatedWalk = await walkIds(repository, { captureSessionId: sessionId, status: "curated" }, 20);
    expect(curatedWalk).toEqual([looseIds[0]!, looseIds[1]!]);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, allIds));
    await db.delete(schema.captureUploadBatches).where(inArray(schema.captureUploadBatches.id, [batchOneId, batchTwoId]));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, [sessionId]));
    await client.close();
  }
});

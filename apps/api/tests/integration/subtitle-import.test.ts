import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { DrizzleSubtitleImportRepository } from "../../src/modules/subtitle-imports/subtitle-import.repository";
import { SubtitleImportWorker } from "../../src/modules/subtitle-imports/subtitle-import.worker";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("imports subtitle cues gradually, in order, and idempotently", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const subtitleRepository = new DrizzleSubtitleImportRepository(db);
  const captureRepository = new DrizzleCaptureRepository(db);
  const sessionId = crypto.randomUUID();
  const importId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const cueIds = Array.from({ length: 3 }, () => crypto.randomUUID());
  const retryImportId = crypto.randomUUID();
  const retryBatchId = crypto.randomUUID();
  const retryCueId = crypto.randomUUID();

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values({ id: sessionId, name: "Subtitle session" });

    await subtitleRepository.create({
      id: importId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      originalFilename: "film.srt",
      cues: [
        { id: cueIds[0]!, position: 0, startMs: 1_000, endMs: 3_500, text: "I'm Marie.\nSister of that pretentious cretin." },
        { id: cueIds[1]!, position: 1, startMs: 4_000, endMs: 6_000, text: "Hello & welcome." },
        { id: cueIds[2]!, position: 2, startMs: 7_000, endMs: 9_000, text: "[MUSIC]" },
      ],
    });

    const [batch] = await db.select().from(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    expect(batch?.expectedCount).toBe(3);
    expect(batch?.captureSessionId).toBe(sessionId);
    expect((await db.select().from(schema.subtitleCues).where(eq(schema.subtitleCues.subtitleImportId, importId))).map((cue) => cue.status)).toEqual(["pending", "pending", "pending"]);

    const firstRun = await new SubtitleImportWorker(subtitleRepository, { limit: 2, paceMs: 0, sleep: async () => {} }).run();
    expect(firstRun.imported).toBe(2);
    expect((await subtitleRepository.findById(importId))?.status).toBe("processing");

    const ordered = await captureRepository.list({ captureSessionId: sessionId, status: "inbox", limit: 10 });
    expect(ordered.map((capture) => capture.id)).toEqual([cueIds[0]!, cueIds[1]!]);
    expect(ordered[0]).toMatchObject({
      kind: "text",
      textContent: "I'm Marie.\nSister of that pretentious cretin.",
      subtitleStartMs: 1_000,
      subtitleEndMs: 3_500,
      batchPosition: 0,
      captureSessionId: sessionId,
      status: "inbox",
    });
    expect(ordered[1]).toMatchObject({ batchPosition: 1, subtitleStartMs: 4_000, subtitleEndMs: 6_000 });

    const secondRun = await new SubtitleImportWorker(subtitleRepository, { limit: 10, paceMs: 0, sleep: async () => {} }).run();
    expect(secondRun.imported).toBe(1);
    expect(secondRun.completedImports).toBe(1);
    expect(await subtitleRepository.findById(importId)).toMatchObject({ status: "completed", importedCues: 3, totalCues: 3 });
    expect((await subtitleRepository.importNextCue(importId)).status).toBe("inactive");

    const repeated = await new SubtitleImportWorker(subtitleRepository, { limit: 10, paceMs: 0, sleep: async () => {} }).run();
    expect(repeated.imported).toBe(0);
    expect(await db.select().from(schema.captures).where(inArray(schema.captures.id, cueIds))).toHaveLength(3);

    // A crash between the capture insert and the cue status update leaves the
    // capture behind. The retry must not fail on the reused cue id.
    await subtitleRepository.create({
      id: retryImportId,
      captureSessionId: null,
      uploadBatchId: retryBatchId,
      originalFilename: "retry.srt",
      cues: [{ id: retryCueId, position: 0, startMs: 0, endMs: 1_000, text: "Retry me." }],
    });
    await db.insert(schema.captures).values({
      id: retryCueId,
      kind: "text",
      textContent: "Retry me.",
      subtitleStartMs: 0,
      subtitleEndMs: 1_000,
      objectKey: null,
      uploadBatchId: retryBatchId,
      batchPosition: 0,
    });
    expect(await subtitleRepository.importNextCue(retryImportId)).toMatchObject({ status: "imported", importedCues: 1, totalCues: 1 });
    expect(await subtitleRepository.findById(retryImportId)).toMatchObject({ status: "completed", importedCues: 1 });
    expect(await db.select().from(schema.captures).where(eq(schema.captures.id, retryCueId))).toHaveLength(1);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [...cueIds, retryCueId]));
    await db.delete(schema.subtitleImports).where(inArray(schema.subtitleImports.id, [importId, retryImportId]));
    await db.delete(schema.captureUploadBatches).where(inArray(schema.captureUploadBatches.id, [batchId, retryBatchId]));
    await db.delete(schema.captureSessions).where(eq(schema.captureSessions.id, sessionId));
    await client.close();
  }
});

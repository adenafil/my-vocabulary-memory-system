import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import type { ObjectStorage } from "../../src/infrastructure/storage/object-storage";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { DrizzleVideoImportRepository } from "../../src/modules/video-imports/video-import.repository";
import { VideoImportService } from "../../src/modules/video-imports/video-import.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

function requireTestDatabase(): string {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }
  return testDatabaseUrl;
}

integrationTest("cancel with removeFrames deletes its captures and their objects", async () => {  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const sessionId = crypto.randomUUID();
  const importId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const captureIds = [crypto.randomUUID(), crypto.randomUUID()];
  const objectKeys = captureIds.map((id) => `captures/test/${id}/display.webp`);
  const sourceFilename = `cancel-${crypto.randomUUID()}.mkv`;
  const deletedObjects: string[] = [];

  const storage = {
    delete: async (objectKey: string) => {
      deletedObjects.push(objectKey);
    },
  } as unknown as ObjectStorage;
  const captureService = new CaptureService(
    new DrizzleCaptureRepository(db),
    storage,
    {} as never,
    900,
  );
  const service = new VideoImportService({
    repository: new DrizzleVideoImportRepository(db),
    sessions: { findById: async () => null },
    inbox: {
      resolve: async () => ({ filename: sourceFilename, path: `/tmp/${sourceFilename}`, sizeBytes: 1_000 }),
      delete: async () => {},
    },
    captures: captureService,
    probe: async () => {
      throw new Error("Cancel must not probe the video.");
    },
  });

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values({ id: sessionId, name: "La Boum" });
    await db.insert(schema.captureUploadBatches).values({
      id: batchId,
      captureSessionId: sessionId,
      expectedCount: captureIds.length,
    });
    await db.insert(schema.videoImports).values({
      id: importId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      sourceFilename,
      sourceSizeBytes: 1_000,
      sourceTitle: "La Boum",
      subtitleSource: "embedded",
      subtitleTrackIndex: 2,
      status: "processing",
      totalCues: captureIds.length,
      startedAt: new Date(),
    });

    for (const [position, captureId] of captureIds.entries()) {
      await db.insert(schema.videoCues).values({
        id: captureId,
        videoImportId: importId,
        position,
        startMs: 1_000 + position * 2_000,
        endMs: 2_000 + position * 2_000,
        text: `Cue ${position + 1}`,
        status: "completed",
        attempts: 1,
        completedAt: new Date(),
      });
      await db.insert(schema.captures).values({
        id: captureId,
        captureSessionId: sessionId,
        uploadBatchId: batchId,
        batchPosition: position,
        status: "inbox",
        kind: "image",
        objectKey: objectKeys[position]!,
        mimeType: "image/webp",
        byteSize: 38_000,
        width: 1_196,
        height: 720,
        contextText: `Cue ${position + 1}`,
        contextSource: "subtitle",
        ocrStatus: "not_applicable",
      });
    }

    const canceled = await service.cancel(importId, { removeFrames: true });

    expect(canceled?.status).toBe("canceled");
    expect(await db.select().from(schema.captures).where(inArray(schema.captures.id, captureIds))).toHaveLength(0);
    expect(deletedObjects.sort()).toEqual([...objectKeys].sort());
    expect(
      await db.select().from(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys)),
    ).toHaveLength(0);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys));
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    await db.delete(schema.captureSessions).where(eq(schema.captureSessions.id, sessionId));
    await client.close();
  }
});

integrationTest("stale source cleanup lists old failed imports once and skips active files", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const staleId = crypto.randomUUID();
  const freshId = crypto.randomUUID();
  const activeId = crypto.randomUUID();
  const sharedOldId = crypto.randomUUID();
  const staleSource = `stale-${crypto.randomUUID()}.mkv`;
  const freshSource = `fresh-${crypto.randomUUID()}.mkv`;
  const activeSource = `active-${crypto.randomUUID()}.mkv`;
  const old = new Date(Date.now() - 72 * 3_600_000);

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.videoImports).values([
      {
        id: staleId,
        sourceFilename: staleSource,
        sourceSizeBytes: 1_000,
        subtitleSource: "embedded",
        status: "completed",
        totalCues: 2,
        processedCues: 2,
        failedCues: 2,
        updatedAt: old,
      },
      {
        id: freshId,
        sourceFilename: freshSource,
        sourceSizeBytes: 1_000,
        subtitleSource: "embedded",
        status: "failed",
        totalCues: 1,
        processedCues: 1,
        failedCues: 1,
      },
      {
        id: activeId,
        sourceFilename: activeSource,
        sourceSizeBytes: 1_000,
        subtitleSource: "embedded",
        status: "processing",
      },
      {
        id: sharedOldId,
        sourceFilename: activeSource,
        sourceSizeBytes: 1_000,
        subtitleSource: "embedded",
        status: "failed",
        totalCues: 1,
        processedCues: 1,
        failedCues: 1,
        updatedAt: old,
      },
    ]);

    const repository = new DrizzleVideoImportRepository(db);
    const stale = await repository.listStaleSources(new Date(Date.now() - 48 * 3_600_000));

    expect(stale.map((record) => record.id)).toEqual([staleId]);
  } finally {
    await db.delete(schema.videoImports).where(
      inArray(schema.videoImports.id, [staleId, freshId, activeId, sharedOldId]),
    );
    await client.close();
  }
});

import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";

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

function uniqueFilename(label: string): string {
  return `${label}-${crypto.randomUUID()}.mkv`;
}

integrationTest("video cue links to one image capture and survives capture deletion", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const sessionId = crypto.randomUUID();
  const importId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const cueId = crypto.randomUUID();
  const sourceFilename = uniqueFilename("la-boum");

  try {
    await runMigrations(db);
    await db.insert(schema.captureSessions).values({ id: sessionId, name: "Video session" });
    await db.insert(schema.captureUploadBatches).values({
      id: batchId,
      captureSessionId: sessionId,
      expectedCount: 1,
    });
    await db.insert(schema.videoImports).values({
      id: importId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      sourceFilename,
      sourceSizeBytes: 1_047_949_021,
      sourceTitle: "La Boum",
      subtitleSource: "embedded",
      subtitleTrackIndex: 2,
      subtitleLanguage: "eng",
      status: "processing",
      totalCues: 1,
      startedAt: new Date(),
    });
    await db.insert(schema.videoCues).values({
      id: cueId,
      videoImportId: importId,
      position: 0,
      startMs: 118_372,
      endMs: 120_932,
      text: "See you, Daddy!",
      status: "completed",
      attempts: 1,
      completedAt: new Date(),
    });
    await db.insert(schema.captures).values({
      id: cueId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      batchPosition: 0,
      status: "inbox",
      kind: "image",
      subtitleStartMs: 118_372,
      subtitleEndMs: 120_932,
      objectKey: `captures/test/${cueId}/display.webp`,
      originalFilename: "la-boum-0000.webp",
      mimeType: "image/webp",
      byteSize: 38_000,
      width: 1_196,
      height: 720,
      contextText: "See you, Daddy!",
      contextSource: "subtitle",
      ocrStatus: "not_applicable",
      sourceType: "film",
      sourceTitle: "La Boum",
    });

    const [capture] = await db.select().from(schema.captures).where(eq(schema.captures.id, cueId));
    expect(capture).toMatchObject({
      kind: "image",
      status: "inbox",
      contextText: "See you, Daddy!",
      contextSource: "subtitle",
      ocrStatus: "not_applicable",
      contentHash: null,
      subtitleStartMs: 118_372,
      subtitleEndMs: 120_932,
      uploadBatchId: batchId,
      batchPosition: 0,
    });

    await expect(
      (async () => {
        await db.insert(schema.videoCues).values({
          id: crypto.randomUUID(),
          videoImportId: importId,
          position: 0,
          startMs: 121_000,
          endMs: 123_000,
          text: "Duplicate position.",
        });
      })(),
    ).rejects.toBeTruthy();

    // Deleting a frame keeps the cue so a retry does not recreate it.
    await db.delete(schema.captures).where(eq(schema.captures.id, cueId));
    const [remainingCue] = await db.select().from(schema.videoCues).where(eq(schema.videoCues.id, cueId));
    expect(remainingCue).toMatchObject({ status: "completed", text: "See you, Daddy!" });

    // Deleting the import removes its cues but leaves captures alone.
    await db.insert(schema.captures).values({
      id: cueId,
      uploadBatchId: batchId,
      batchPosition: 0,
      kind: "image",
      objectKey: `captures/test/${cueId}/display.webp`,
      mimeType: "image/webp",
      byteSize: 38_000,
      width: 1_196,
      height: 720,
      contextText: "See you, Daddy!",
      contextSource: "subtitle",
      ocrStatus: "not_applicable",
    });
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
    expect(await db.select().from(schema.videoCues).where(eq(schema.videoCues.videoImportId, importId))).toHaveLength(0);
    expect(await db.select().from(schema.captures).where(eq(schema.captures.id, cueId))).toHaveLength(1);
  } finally {
    await db.delete(schema.captures).where(eq(schema.captures.id, cueId));
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    await db.delete(schema.captureSessions).where(eq(schema.captureSessions.id, sessionId));
    await client.close();
  }
});

integrationTest("one active import per source file and session deletion detaches history", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const sessionId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const firstImportId = crypto.randomUUID();
  const secondImportId = crypto.randomUUID();
  const cueId = crypto.randomUUID();
  const captureId = crypto.randomUUID();
  const sourceFilename = uniqueFilename("active-import");

  try {
    await runMigrations(db);
    await db.insert(schema.captureSessions).values({ id: sessionId });
    await db.insert(schema.captureUploadBatches).values({
      id: batchId,
      captureSessionId: sessionId,
      expectedCount: 1,
    });
    await db.insert(schema.videoImports).values({
      id: firstImportId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      sourceFilename,
      sourceSizeBytes: 1_000,
      subtitleSource: "embedded",
      status: "queued",
    });
    await expect(
      (async () => {
        await db.insert(schema.videoImports).values({
          id: secondImportId,
          sourceFilename,
          sourceSizeBytes: 1_000,
          subtitleSource: "embedded",
          status: "preparing",
        });
      })(),
    ).rejects.toBeTruthy();

    // Once the first import stops, the same file can be imported again.
    await db
      .update(schema.videoImports)
      .set({ status: "completed", completedAt: new Date() })
      .where(eq(schema.videoImports.id, firstImportId));
    await db.insert(schema.videoImports).values({
      id: secondImportId,
      captureSessionId: sessionId,
      sourceFilename,
      sourceSizeBytes: 1_000,
      subtitleSource: "upload",
      subtitleFilename: "film.srt",
      status: "processing",
      totalCues: 1,
    });
    await db.insert(schema.videoCues).values({
      id: cueId,
      videoImportId: secondImportId,
      position: 0,
      startMs: 0,
      endMs: 1_000,
      text: "Hello.",
    });
    await db.insert(schema.captures).values({
      id: captureId,
      captureSessionId: sessionId,
      uploadBatchId: batchId,
      batchPosition: 0,
      kind: "image",
      objectKey: `captures/test/${captureId}/display.webp`,
      mimeType: "image/webp",
      byteSize: 1_000,
      width: 100,
      height: 100,
      contextSource: "subtitle",
      ocrStatus: "not_applicable",
    });

    // Session deletion removes the batch and detaches both the import and the
    // frames, but never deletes the frames themselves.
    await db.delete(schema.captureSessions).where(eq(schema.captureSessions.id, sessionId));

    const [detachedImport] = await db
      .select()
      .from(schema.videoImports)
      .where(eq(schema.videoImports.id, secondImportId));
    expect(detachedImport).toMatchObject({
      captureSessionId: null,
      uploadBatchId: null,
      sourceFilename,
    });
    const [detachedCapture] = await db
      .select()
      .from(schema.captures)
      .where(eq(schema.captures.id, captureId));
    expect(detachedCapture).toMatchObject({ captureSessionId: null, uploadBatchId: null });
    expect(await db.select().from(schema.videoCues).where(eq(schema.videoCues.id, cueId))).toHaveLength(1);
  } finally {
    await db.delete(schema.captures).where(eq(schema.captures.id, captureId));
    await db
      .delete(schema.videoImports)
      .where(inArray(schema.videoImports.id, [firstImportId, secondImportId]));
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    await db.delete(schema.captureSessions).where(eq(schema.captureSessions.id, sessionId));
    await client.close();
  }
});

integrationTest("video import and cue checks reject invalid rows", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const importId = crypto.randomUUID();
  const cueId = crypto.randomUUID();
  const sourceFilename = uniqueFilename("constraints");

  try {
    await runMigrations(db);
    await expect(
      (async () => {
        await db.insert(schema.videoImports).values({
          id: crypto.randomUUID(),
          sourceFilename,
          sourceSizeBytes: -1,
          subtitleSource: "embedded",
        });
      })(),
    ).rejects.toBeTruthy();

    await db.insert(schema.videoImports).values({
      id: importId,
      sourceFilename,
      sourceSizeBytes: 1_000,
      subtitleSource: "embedded",
      totalCues: 1,
    });
    await expect(
      (async () => {
        await db.insert(schema.videoCues).values({
          id: cueId,
          videoImportId: importId,
          position: 0,
          startMs: 5_000,
          endMs: 5_000,
          text: "Zero length.",
        });
      })(),
    ).rejects.toBeTruthy();
    await expect(
      (async () => {
        await db.insert(schema.videoCues).values({
          id: crypto.randomUUID(),
          videoImportId: importId,
          position: -1,
          startMs: 0,
          endMs: 1_000,
          text: "Negative position.",
        });
      })(),
    ).rejects.toBeTruthy();
    await expect(
      (async () => {
        await db
          .update(schema.videoImports)
          .set({ processedCues: 2 })
          .where(eq(schema.videoImports.id, importId));
      })(),
    ).rejects.toBeTruthy();
  } finally {
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
    await client.close();
  }
});

integrationTest("YouTube imports require provenance and allow one active import per video", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const firstImportId = crypto.randomUUID();
  const secondImportId = crypto.randomUUID();
  const videoId = crypto.randomUUID().replace(/-/g, "").slice(0, 11);
  const sourceFilename = `${videoId}.mp4`;

  try {
    await runMigrations(db);
    await expect(
      (async () => {
        await db.insert(schema.videoImports).values({
          id: crypto.randomUUID(),
          sourceKind: "youtube_url",
          sourceFilename,
          subtitleSource: "youtube",
          subtitleOrigin: "auto",
        });
      })(),
    ).rejects.toBeTruthy();

    await expect(
      (async () => {
        await db.insert(schema.videoImports).values({
          id: crypto.randomUUID(),
          sourceKind: "youtube_url",
          sourceFilename,
          sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
          sourceVideoId: videoId,
          sourceDurationMs: 0,
          subtitleSource: "youtube",
          subtitleOrigin: "auto",
        });
      })(),
    ).rejects.toBeTruthy();

    // source_size_bytes defaults to 0 until the worker downloads the video.
    await db.insert(schema.videoImports).values({
      id: firstImportId,
      sourceKind: "youtube_url",
      sourceFilename,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      sourceVideoId: videoId,
      sourceChannel: "A channel",
      sourceDurationMs: 60_000,
      subtitleSource: "youtube",
      subtitleLanguage: "en",
      subtitleOrigin: "auto",
      subtitleTranslated: false,
      status: "queued",
    });
    const [created] = await db
      .select()
      .from(schema.videoImports)
      .where(eq(schema.videoImports.id, firstImportId));
    expect(created).toMatchObject({
      sourceKind: "youtube_url",
      sourceSizeBytes: 0,
      subtitleOrigin: "auto",
      subtitleTranslated: false,
    });

    await expect(
      (async () => {
        await db.insert(schema.videoImports).values({
          id: secondImportId,
          sourceKind: "youtube_url",
          sourceFilename,
          sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
          sourceVideoId: videoId,
          subtitleSource: "youtube",
          subtitleOrigin: "auto",
          status: "processing",
        });
      })(),
    ).rejects.toBeTruthy();

    // Once the first import stops, the same video can be imported again.
    await db
      .update(schema.videoImports)
      .set({ status: "completed", completedAt: new Date() })
      .where(eq(schema.videoImports.id, firstImportId));
    await db.insert(schema.videoImports).values({
      id: secondImportId,
      sourceKind: "youtube_url",
      sourceFilename,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      sourceVideoId: videoId,
      subtitleSource: "youtube",
      subtitleOrigin: "auto",
      status: "queued",
    });
  } finally {
    await db
      .delete(schema.videoImports)
      .where(inArray(schema.videoImports.id, [firstImportId, secondImportId]));
    await client.close();
  }
}, 30_000);

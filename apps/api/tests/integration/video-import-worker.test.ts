import { expect, test } from "bun:test";
import { SQL } from "bun";
import { asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import type { VideoSourceStore } from "../../src/modules/video-imports/video-file-inbox";
import { DrizzleVideoImportRepository } from "../../src/modules/video-imports/video-import.repository";
import { VideoImportWorker } from "../../src/modules/video-imports/video-import.worker";
import type { RenderVideoFrameOptions } from "../../src/modules/video-imports/video-frame-renderer";
import type { VideoProbe } from "../../src/modules/video-imports/video-frame-extractor";
import type { YouTubeSource } from "../../src/modules/video-imports/youtube-client";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

const SRT = `1
00:00:01,000 --> 00:00:03,000
Keep one

2
00:00:04,000 --> 00:00:06,000
Fail me

3
00:00:07,000 --> 00:00:09,000
Keep two
`;

function requireTestDatabase(): string {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }
  return testDatabaseUrl;
}

function probe(): VideoProbe {
  return {
    durationMs: 60_000,
    width: 1_196,
    height: 720,
    videoCodec: "h264",
    pixFmt: "yuv420p",
    colorTransfer: null,
    colorPrimaries: null,
    isHdr: false,
    hasAudio: true,
    subtitleTracks: [
      { index: 2, codec: "subrip", language: "eng", title: null, textBased: true, forced: false, default: true },
    ],
  };
}

function fakeDependencies(failOn: string | null = null) {
  const objects = new Map<string, Uint8Array>();
  const deleted: string[] = [];
  const queuedDeletionKeys: string[] = [];
  const inbox: VideoSourceStore = {
    resolve: async (filename) => ({
      filename,
      path: `/tmp/${filename}`,
      sizeBytes: 1_000,
    }),
    delete: async (filename) => {
      deleted.push(filename);
    },
  };
  return {
    objects,
    deleted,
    queuedDeletionKeys,
    deletionJobs: {
      createDeletionJobs: async (objectKeys: string[]) => {
        queuedDeletionKeys.push(...objectKeys);
      },
    },
    inbox,
    probe: async () => probe(),
    extractSubtitle: async () => SRT,
    extractFrame: async () => new Uint8Array([1, 2, 3]),
    renderFrame: async (_png: Uint8Array, options?: RenderVideoFrameOptions) => {
      if (failOn && options?.subtitleText === failOn) {
        throw new Error(`Synthetic render failure for ${failOn}.`);
      }
      return {
        bytes: new Uint8Array([4, 5, 6, 7]),
        mimeType: "image/webp" as const,
        width: 1_280,
        height: 720,
      };
    },
    storage: {
      put: async (objectKey: string, bytes: Uint8Array) => {
        objects.set(objectKey, bytes);
      },
      delete: async (objectKey: string) => {
        objects.delete(objectKey);
      },
    },
  };
}

async function createImport(
  repository: DrizzleVideoImportRepository,
  marker: string,
) {
  const importId = crypto.randomUUID();
  await repository.create({
    id: importId,
    captureSessionId: null,
    sourceFilename: `${marker}.mkv`,
    sourceSizeBytes: 1_000,
    sourceTitle: marker,
    subtitleSource: "embedded",
    subtitleTrackIndex: 2,
    subtitleLanguage: "eng",
    subtitleFilename: null,
    offsetMs: 0,
    burnSubtitle: true,
  });
  return importId;
}

integrationTest("worker turns each subtitle cue into one image capture and keeps retries idempotent", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `worker-success-${crypto.randomUUID()}`;
  const fakes = fakeDependencies();
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createImport(repository, marker);
    const worker = new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    );
    const report = await worker.run();

    expect(report).toMatchObject({
      processedCues: 3,
      completedImports: 1,
      failedImports: 0,
      failedCues: 0,
      stoppedByRuntime: false,
    });

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "completed",
      totalCues: 3,
      processedCues: 3,
      failedCues: 0,
    });
    expect(view?.sourceDeletedAt).not.toBeNull();
    expect(view?.uploadBatchId).not.toBeNull();
    expect(fakes.deleted).toEqual([`${marker}.mkv`]);

    const cues = await db
      .select()
      .from(schema.videoCues)
      .where(eq(schema.videoCues.videoImportId, importId))
      .orderBy(asc(schema.videoCues.position));
    expect(cues.map((cue) => cue.status)).toEqual(["completed", "completed", "completed"]);

    const captures = await db
      .select()
      .from(schema.captures)
      .where(inArray(schema.captures.id, cues.map((cue) => cue.id)))
      .orderBy(asc(schema.captures.batchPosition));
    expect(captures).toHaveLength(3);
    expect(captures[0]).toMatchObject({
      kind: "image",
      status: "inbox",
      contextText: "Keep one",
      contextSource: "subtitle",
      ocrStatus: "not_applicable",
      contentHash: null,
      subtitleStartMs: 1_000,
      subtitleEndMs: 3_000,
      batchPosition: 0,
      uploadBatchId: view?.uploadBatchId,
      sourceType: "film",
      sourceTitle: marker,
      mimeType: "image/webp",
      byteSize: 4,
      width: 1_280,
      height: 720,
    });
    expect(captures.map((capture) => capture.batchPosition)).toEqual([0, 1, 2]);
    expect(fakes.objects.size).toBe(3);

    const repeated = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(repeated.processedCues).toBe(0);
    expect(await db.select().from(schema.captures).where(eq(schema.captures.sourceTitle, marker))).toHaveLength(3);
  } finally {
    if (importId) {
      const view = await repository.findById(importId);
      await db.delete(schema.captures).where(eq(schema.captures.sourceTitle, marker));
      await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
      if (view?.uploadBatchId) {
        await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
      }
    }
    await client.close();
  }
});

integrationTest("worker records a failed cue, keeps the source, and continues", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `worker-failure-${crypto.randomUUID()}`;
  const fakes = fakeDependencies("Fail me");
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createImport(repository, marker);
    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 3,
      completedImports: 1,
      failedCues: 1,
    });
    const view = await repository.findById(importId);
    expect(view).toMatchObject({ status: "completed", processedCues: 3, failedCues: 1 });
    expect(view?.sourceDeletedAt).toBeNull();
    expect(fakes.deleted).toEqual([]);
    expect(await db.select().from(schema.captures).where(eq(schema.captures.sourceTitle, marker))).toHaveLength(2);

    const cues = await db
      .select()
      .from(schema.videoCues)
      .where(eq(schema.videoCues.videoImportId, importId))
      .orderBy(asc(schema.videoCues.position));
    expect(cues.map((cue) => cue.status)).toEqual(["completed", "failed", "completed"]);
    expect(cues[1]?.errorMessage).toContain("Synthetic render failure");
    expect(cues[1]?.attempts).toBe(1);

    const reset = await repository.resetFailedCues(importId);
    expect(reset).toMatchObject({ status: "processing", failedCues: 0, processedCues: 2 });
    expect(await repository.claimNextCue(importId)).toMatchObject({
      cue: { position: 1, status: "processing", attempts: 1 },
    });
  } finally {
    if (importId) {
      const view = await repository.findById(importId);
      await db.delete(schema.captures).where(eq(schema.captures.sourceTitle, marker));
      await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
      if (view?.uploadBatchId) {
        await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
      }
    }
    await client.close();
  }
});

integrationTest("worker queues a frame object when a canceled capture's delete fails", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `worker-cancel-${crypto.randomUUID()}`;
  const fakes = fakeDependencies();
  fakes.storage.delete = async () => {
    throw new Error("Synthetic storage delete failure.");
  };
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createImport(repository, marker);
    // Simulate the import being canceled after the frame was written but
    // before its capture row could be committed.
    repository.recordCapture = async () => ({ status: "inactive" });

    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 0,
      completedImports: 0,
      failedImports: 0,
      failedCues: 0,
    });
    expect(fakes.objects.size).toBe(1);
    expect(fakes.queuedDeletionKeys).toHaveLength(1);
    expect(fakes.queuedDeletionKeys[0]).toMatch(/^captures\/\d{4}\/\d{2}\/[0-9a-f-]{36}\/display\.webp$/);
  } finally {
    if (importId) {
      const view = await repository.findById(importId);
      await db.delete(schema.captures).where(eq(schema.captures.sourceTitle, marker));
      await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
      if (view?.uploadBatchId) {
        await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
      }
    }
    await client.close();
  }
});

integrationTest("requested-only worker ignores imports that were not requested", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const requestedMarker = `worker-requested-${crypto.randomUUID()}`;
  const idleMarker = `worker-idle-${crypto.randomUUID()}`;
  const fakes = fakeDependencies();
  let requestedId: string | null = null;
  let idleId: string | null = null;

  try {
    await runMigrations(db);
    requestedId = await createImport(repository, requestedMarker);
    idleId = await createImport(repository, idleMarker);
    await repository.requestRun(requestedId);

    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 2, paceMs: 0, requestedOnly: true, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({ processedCues: 3, completedImports: 1 });
    expect(await repository.findById(requestedId)).toMatchObject({ status: "completed" });
    expect(await repository.findById(idleId)).toMatchObject({ status: "queued", processedCues: 0 });
  } finally {
    for (const [id, marker] of [[requestedId, requestedMarker], [idleId, idleMarker]] as const) {
      if (!id) continue;
      const view = await repository.findById(id);
      await db.delete(schema.captures).where(eq(schema.captures.sourceTitle, marker));
      await db.delete(schema.videoImports).where(eq(schema.videoImports.id, id));
      if (view?.uploadBatchId) {
        await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
      }
    }
    await client.close();
  }
});

integrationTest("worker removes a YouTube folder recreated after the import was canceled", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const importId = crypto.randomUUID();
  const videoId = crypto.randomUUID().replace(/-/g, "").slice(0, 11);
  const deletedFolders: string[] = [];
  const fakes = fakeDependencies();

  try {
    await runMigrations(db);
    await repository.create({
      id: importId,
      captureSessionId: null,
      sourceKind: "youtube_url",
      sourceFilename: `${videoId}.mp4`,
      sourceSizeBytes: 0,
      sourceTitle: "Canceled download",
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      sourceVideoId: videoId,
      sourceChannel: "A channel",
      sourceDurationMs: 60_000,
      subtitleSource: "youtube",
      subtitleTrackIndex: null,
      subtitleLanguage: "en",
      subtitleFilename: null,
      subtitleOrigin: "auto",
      offsetMs: 0,
      burnSubtitle: true,
    });

    const youtube: YouTubeSource = {
      inspect: async () => { throw new Error("inspect is not used by the worker."); },
      lookup: async () => { throw new Error("lookup is not used by the worker."); },
      prepare: async (record) => {
        // The API cancels while the download is still running: it removes the
        // work folder and marks the source deleted, then this prepare call
        // recreates the folder and finishes the download.
        await repository.cancel(record.id);
        await repository.markSourceDeleted(record.id);
        return {
          path: `/tmp/${record.id}/${videoId}.mp4`,
          filename: `${videoId}.mp4`,
          sizeBytes: 128,
          cues: [{ id: crypto.randomUUID(), position: 0, startMs: 1_000, endMs: 2_000, text: "Bonjour" }],
          subtitleLanguage: "en",
          subtitleOrigin: "auto",
          subtitleTranslated: false,
        };
      },
      resolveVideo: async () => { throw new Error("resolveVideo is not used by this test."); },
      downloadVideo: async () => { throw new Error("downloadVideo is not used by this test."); },
      delete: async (id) => { deletedFolders.push(id); },
    };

    const report = await new VideoImportWorker(
      { repository, ...fakes, youtube },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 0,
      completedImports: 0,
      failedImports: 0,
    });
    expect(deletedFolders).toEqual([importId]);
    expect(await repository.findById(importId)).toMatchObject({ status: "canceled" });
    expect(fakes.deleted).toEqual([]);
  } finally {
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
    await client.close();
  }
});

integrationTest("worker prepares cues from an embedded English track", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `worker-prepare-${crypto.randomUUID()}`;
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createImport(repository, marker);
    const prepared = await repository.prepare(importId, [
      { id: crypto.randomUUID(), position: 0, startMs: 1_000, endMs: 2_000, text: "A" },
      { id: crypto.randomUUID(), position: 1, startMs: 3_000, endMs: 4_000, text: "B" },
    ]);
    expect(prepared).toEqual({ status: "prepared", totalCues: 2 });

    const view = await repository.findById(importId);
    expect(view).toMatchObject({ status: "processing", totalCues: 2, processedCues: 0 });
    expect(view?.uploadBatchId).not.toBeNull();
    const batch = await db
      .select()
      .from(schema.captureUploadBatches)
      .where(eq(schema.captureUploadBatches.id, view!.uploadBatchId!));
    expect(batch[0]?.expectedCount).toBe(2);
    expect(await db.select().from(schema.videoCues).where(eq(schema.videoCues.videoImportId, importId))).toHaveLength(2);
  } finally {
    if (importId) {
      const view = await repository.findById(importId);
      await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
      if (view?.uploadBatchId) {
        await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
      }
    }
    await client.close();
  }
});

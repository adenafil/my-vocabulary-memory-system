import { expect, test } from "bun:test";
import { SQL } from "bun";
import { asc, count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import type { Database } from "../../src/db/client";
import type { VideoImportRecord } from "../../src/modules/video-imports/video-import.repository";
import { DrizzleVideoImportRepository } from "../../src/modules/video-imports/video-import.repository";
import { VideoImportWorker } from "../../src/modules/video-imports/video-import.worker";
import type { RenderVideoFrameOptions } from "../../src/modules/video-imports/video-frame-renderer";
import type { VideoProbe } from "../../src/modules/video-imports/video-frame-extractor";
import {
  YouTubeError,
  type YouTubePreparedSource,
  type YouTubeSource,
} from "../../src/modules/video-imports/youtube-client";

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

function makeVideoId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 11);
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
    hasAudio: false,
    subtitleTracks: [],
  };
}

const CUES = [
  { position: 0, startMs: 1_000, endMs: 3_000, text: "Keep one" },
  { position: 1, startMs: 4_000, endMs: 6_000, text: "Fail me" },
  { position: 2, startMs: 7_000, endMs: 9_000, text: "Keep two" },
];

function fakeDependencies(videoId: string, options: {
  failOn?: string | null;
  failPrepareTimes?: number;
} = {}) {
  const objects = new Map<string, Uint8Array>();
  const queuedDeletionKeys: string[] = [];
  let prepareAttempts = 0;
  const preparedRecords: VideoImportRecord[] = [];
  const prepareOptions: Array<{ signal?: AbortSignal; includeVideo?: boolean } | undefined> = [];
  const resolvedRecords: VideoImportRecord[] = [];
  const deletedWorkFolders: string[] = [];

  const youtube: YouTubeSource = {
    lookup: async () => {
      throw new Error("The worker must not inspect YouTube.");
    },
    inspect: async () => {
      throw new Error("The worker must not inspect YouTube.");
    },
    prepare: async (record, prepareArgs): Promise<YouTubePreparedSource> => {
      prepareAttempts += 1;
      preparedRecords.push(record);
      prepareOptions.push(prepareArgs);
      if (prepareAttempts <= (options.failPrepareTimes ?? 0)) {
        throw new YouTubeError("YOUTUBE_DOWNLOAD_FAILED", "Synthetic caption failure.");
      }
      return {
        path: `/tmp/${record.id}/${videoId}.mp4`,
        filename: `${videoId}.mp4`,
        sizeBytes: 2_048,
        cues: CUES.map((cue) => ({ ...cue, id: crypto.randomUUID() })),
        subtitleLanguage: "en",
        subtitleOrigin: "auto",
        subtitleTranslated: false,
      };
    },
    resolveVideo: async (record) => {
      resolvedRecords.push(record);
      return {
        path: `/tmp/${record.id}/${videoId}.mp4`,
        filename: `${videoId}.mp4`,
        sizeBytes: 2_048,
      };
    },
    downloadVideo: async () => {
      throw new Error("The import worker must not re-download videos for frames.");
    },
    delete: async (importId) => {
      deletedWorkFolders.push(importId);
    },
  };

  return {
    youtube,
    objects,
    queuedDeletionKeys,
    preparedRecords,
    prepareOptions,
    resolvedRecords,
    deletedWorkFolders,
    prepareAttempts: () => prepareAttempts,
    deletionJobs: {
      createDeletionJobs: async (objectKeys: string[]) => {
        queuedDeletionKeys.push(...objectKeys);
      },
    },
    inbox: {
      resolve: async () => {
        throw new Error("YouTube imports must not use the server inbox.");
      },
      delete: async () => {
        throw new Error("YouTube imports must delete their own work folder.");
      },
    },
    probe: async () => probe(),
    extractSubtitle: async () => {
      throw new Error("YouTube imports must not extract embedded subtitles.");
    },
    extractFrame: async () => new Uint8Array([1, 2, 3]),
    renderFrame: async (_png: Uint8Array, renderOptions?: RenderVideoFrameOptions) => {
      if (options.failOn && renderOptions?.subtitleText === options.failOn) {
        throw new Error(`Synthetic render failure for ${options.failOn}.`);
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

async function createYouTubeImport(
  repository: DrizzleVideoImportRepository,
  marker: string,
  videoId: string,
  options: { captureFrames?: boolean } = {},
) {
  const importId = crypto.randomUUID();
  await repository.create({
    id: importId,
    captureSessionId: null,
    sourceKind: "youtube_url",
    sourceFilename: `${videoId}.mp4`,
    sourceSizeBytes: 0,
    sourceTitle: marker,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    sourceVideoId: videoId,
    sourceChannel: "A channel",
    sourceDurationMs: 60_000,
    subtitleSource: "youtube",
    subtitleTrackIndex: null,
    subtitleLanguage: "en",
    subtitleFilename: null,
    subtitleOrigin: "auto",
    subtitleTranslated: false,
    offsetMs: 0,
    burnSubtitle: true,
    captureFrames: options.captureFrames ?? true,
  });
  return importId;
}

async function cleanup(
  db: Database,
  repository: DrizzleVideoImportRepository,
  importId: string,
  marker: string,
) {
  const view = await repository.findById(importId);
  await db.delete(schema.captures).where(eq(schema.captures.sourceTitle, marker));
  await db.delete(schema.videoImports).where(eq(schema.videoImports.id, importId));
  if (view?.uploadBatchId) {
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, view.uploadBatchId));
  }
}

integrationTest("worker imports YouTube auto captions with provenance and deletes the download", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-auto-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId);
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId);
    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 3,
      completedImports: 1,
      failedImports: 0,
      failedCues: 0,
    });

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "completed",
      totalCues: 3,
      processedCues: 3,
      failedCues: 0,
      sourceFilename: `${videoId}.mp4`,
      sourceSizeBytes: 2_048,
    });
    expect(view?.downloadedAt).toBeInstanceOf(Date);
    expect(view?.sourceDeletedAt).not.toBeNull();

    expect(fakes.preparedRecords).toHaveLength(1);
    expect(fakes.preparedRecords[0]).toMatchObject({
      id: importId,
      sourceKind: "youtube_url",
      sourceVideoId: videoId,
      subtitleOrigin: "auto",
    });
    expect(fakes.deletedWorkFolders).toEqual([importId]);
    expect(fakes.resolvedRecords).toHaveLength(3);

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
      contextSource: "subtitle_auto",
      sourceType: "YouTube",
      sourceTitle: marker,
      sourceDetail: "A channel",
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}&t=1s`,
      subtitleStartMs: 1_000,
      subtitleEndMs: 3_000,
      batchPosition: 0,
      uploadBatchId: view?.uploadBatchId,
      mimeType: "image/webp",
      width: 1_280,
      height: 720,
    });
    expect(captures.map((capture) => capture.sourceUrl)).toEqual([
      `https://www.youtube.com/watch?v=${videoId}&t=1s`,
      `https://www.youtube.com/watch?v=${videoId}&t=4s`,
      `https://www.youtube.com/watch?v=${videoId}&t=7s`,
    ]);
    expect(captures.every((capture) => capture.contextSource === "subtitle_auto")).toBeTrue();
    expect(fakes.objects.size).toBe(3);

    // A completed YouTube import is idempotent: nothing is downloaded again.
    const repeated = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();
    expect(repeated.processedCues).toBe(0);
    expect(fakes.prepareAttempts()).toBe(1);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

integrationTest("worker imports YouTube captions as timestamp-only moments when frames are off", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-moments-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId);
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId, { captureFrames: false });
    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 3,
      completedImports: 1,
      failedImports: 0,
      failedCues: 0,
    });

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "completed",
      totalCues: 3,
      processedCues: 3,
      failedCues: 0,
      captureFrames: false,
    });
    expect(view?.sourceDeletedAt).not.toBeNull();
    expect(fakes.prepareOptions[0]).toMatchObject({ includeVideo: false });
    expect(fakes.resolvedRecords).toHaveLength(0);
    expect(fakes.objects.size).toBe(0);
    expect(fakes.queuedDeletionKeys).toHaveLength(0);
    expect(fakes.deletedWorkFolders).toEqual([importId]);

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
      kind: "moment",
      status: "inbox",
      textContent: null,
      objectKey: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      contextText: "Keep one",
      contextSource: "subtitle_auto",
      sourceType: "YouTube",
      sourceTitle: marker,
      sourceDetail: "A channel",
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}&t=1s`,
      subtitleStartMs: 1_000,
      subtitleEndMs: 3_000,
      ocrStatus: "not_applicable",
      frameStatus: null,
      batchPosition: 0,
    });
    expect(captures.every((capture) => capture.kind === "moment")).toBeTrue();
    expect(captures.every((capture) => capture.objectKey === null)).toBeTrue();

    // A completed moment import is idempotent and never re-downloads captions.
    const repeated = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();
    expect(repeated.processedCues).toBe(0);
    expect(fakes.prepareAttempts()).toBe(1);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

integrationTest("moment import chunks captures beyond the PostgreSQL parameter limit", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-many-moments-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const cueCount = 2_700;
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId, { captureFrames: false });
    const prepared = await repository.prepare(
      importId,
      Array.from({ length: cueCount }, (_, index) => ({
        id: crypto.randomUUID(),
        position: index,
        startMs: index * 1_000,
        endMs: index * 1_000 + 1_500,
        text: `Cue ${index}`,
      })),
    );
    expect(prepared).toEqual({ status: "prepared", totalCues: cueCount });

    const result = await repository.completeMomentImport(importId);
    expect(result).toEqual({ status: "completed", totalCues: cueCount, createdCount: cueCount });

    const [captured] = await db
      .select({ total: count() })
      .from(schema.captures)
      .where(eq(schema.captures.sourceTitle, marker));
    expect(captured?.total).toBe(cueCount);

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "completed",
      totalCues: cueCount,
      processedCues: cueCount,
      failedCues: 0,
    });

    // Re-running a completed moment import must not duplicate captures.
    const repeated = await repository.completeMomentImport(importId);
    expect(repeated).toEqual({ status: "completed", totalCues: cueCount, createdCount: 0 });
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 60_000);

integrationTest("worker keeps a failed YouTube download for retry and does not download it twice", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-retry-cue-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId, { failOn: "Fail me" });
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId);
    await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    const failedRun = await repository.findById(importId);
    expect(failedRun).toMatchObject({
      status: "completed",
      processedCues: 3,
      failedCues: 1,
    });
    expect(failedRun?.sourceDeletedAt).toBeNull();
    expect(fakes.deletedWorkFolders).toEqual([]);
    expect(fakes.prepareAttempts()).toBe(1);

    const retried = await repository.retryYouTube(importId);
    expect(retried).toMatchObject({ status: "queued", failedCues: 0 });
    expect(retried?.runRequestedAt).not.toBeNull();
    expect(retried?.sourceDeletedAt).toBeNull();

    // The work folder was kept because a cue failed, so retry reuses it.
    fakes.renderFrame = async () => ({
      bytes: new Uint8Array([8, 9, 10]),
      mimeType: "image/webp" as const,
      width: 1_280,
      height: 720,
    });
    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();
    expect(report).toMatchObject({ processedCues: 1, failedCues: 0 });

    const completed = await repository.findById(importId);
    expect(completed).toMatchObject({ status: "completed", processedCues: 3, failedCues: 0 });
    expect(completed?.sourceDeletedAt).not.toBeNull();
    expect(fakes.prepareAttempts()).toBe(1);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
    expect(await db.select().from(schema.captures).where(eq(schema.captures.sourceTitle, marker))).toHaveLength(3);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

integrationTest("worker re-downloads a YouTube import that failed before any cue existed", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-retry-download-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId, { failPrepareTimes: 1 });
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId);
    await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();

    const failedRun = await repository.findById(importId);
    expect(failedRun).toMatchObject({
      status: "failed",
      totalCues: 0,
      processedCues: 0,
      failedCues: 0,
    });
    expect(failedRun?.errorMessage).toContain("YOUTUBE_DOWNLOAD_FAILED");
    expect(fakes.prepareAttempts()).toBe(1);

    // No cue failed, but a YouTube retry still has to be possible.
    const retried = await repository.retryYouTube(importId);
    expect(retried).toMatchObject({ status: "queued", failedCues: 0, totalCues: 0 });
    expect(retried?.runRequestedAt).not.toBeNull();

    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, onLog: () => {} },
    ).run();
    expect(report).toMatchObject({ processedCues: 3, completedImports: 1, failedCues: 0 });

    const completed = await repository.findById(importId);
    expect(completed).toMatchObject({
      status: "completed",
      totalCues: 3,
      processedCues: 3,
      failedCues: 0,
    });
    expect(completed?.downloadedAt).toBeInstanceOf(Date);
    expect(completed?.sourceDeletedAt).not.toBeNull();
    expect(fakes.prepareAttempts()).toBe(2);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

integrationTest("worker leaves a canceled YouTube import untouched when the download finishes late", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-cancel-during-prepare-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId);
  let importId: string | null = null;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId);

    // The cancel lands while yt-dlp is still downloading, then prepare returns
    // normally. The worker must not record the download or prepare cues.
    fakes.youtube.prepare = async (record): Promise<YouTubePreparedSource> => {
      await repository.cancel(record.id);
      return {
        path: `/tmp/${record.id}/${videoId}.mp4`,
        filename: `${videoId}.mp4`,
        sizeBytes: 2_048,
        cues: CUES.map((cue) => ({ ...cue, id: crypto.randomUUID() })),
        subtitleLanguage: "en",
        subtitleOrigin: "auto",
        subtitleTranslated: false,
      };
    };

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

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "canceled",
      totalCues: 0,
      processedCues: 0,
      sourceSizeBytes: 0,
    });
    expect(view?.downloadedAt).toBeNull();
    expect(view?.sourceDeletedAt).toBeInstanceOf(Date);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
    expect(
      await db.select().from(schema.videoCues).where(eq(schema.videoCues.videoImportId, importId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.captures).where(eq(schema.captures.sourceTitle, marker)),
    ).toHaveLength(0);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

integrationTest("worker aborts the YouTube download when the import is canceled", async () => {
  const client = new SQL({ url: requireTestDatabase(), max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleVideoImportRepository(db);
  const marker = `youtube-cancel-aborts-${crypto.randomUUID()}`;
  const videoId = makeVideoId();
  const fakes = fakeDependencies(videoId);
  let importId: string | null = null;
  let aborted = false;

  try {
    await runMigrations(db);
    importId = await createYouTubeImport(repository, marker, videoId);

    // The cancel lands while yt-dlp is still running. The fake download only
    // settles when the worker notices the cancel and aborts its signal.
    fakes.youtube.prepare = async (record, options): Promise<YouTubePreparedSource> => {
      await repository.cancel(record.id);
      return new Promise<never>((_resolve, reject) => {
        const signal = options?.signal;
        if (!signal) {
          reject(new Error("The worker did not pass an abort signal."));
          return;
        }
        const cancel = () => {
          aborted = true;
          reject(new YouTubeError("YOUTUBE_CANCELED", "The YouTube import was canceled."));
        };
        if (signal.aborted) {
          cancel();
          return;
        }
        signal.addEventListener("abort", cancel, { once: true });
      });
    };

    const report = await new VideoImportWorker(
      { repository, ...fakes },
      { limit: 1, paceMs: 0, cancelPollMs: 10, onLog: () => {} },
    ).run();

    expect(report).toMatchObject({
      processedCues: 0,
      completedImports: 0,
      failedImports: 0,
      failedCues: 0,
    });
    expect(aborted).toBeTrue();

    const view = await repository.findById(importId);
    expect(view).toMatchObject({
      status: "canceled",
      totalCues: 0,
      processedCues: 0,
      sourceSizeBytes: 0,
    });
    expect(view?.downloadedAt).toBeNull();
    expect(view?.sourceDeletedAt).toBeInstanceOf(Date);
    expect(fakes.deletedWorkFolders).toEqual([importId]);
    expect(
      await db.select().from(schema.videoCues).where(eq(schema.videoCues.videoImportId, importId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.captures).where(eq(schema.captures.sourceTitle, marker)),
    ).toHaveLength(0);
  } finally {
    if (importId) await cleanup(db, repository, importId, marker);
    await client.close();
  }
}, 30_000);

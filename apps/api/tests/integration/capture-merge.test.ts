import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("merges and splits video frames atomically, moving encounters back with their frame", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const storage = new FakeObjectStorage();
  const service = new CaptureService(repository, storage, new FakeImageProcessor(), 60);

  const videoImportId = crypto.randomUUID();
  const termId = crypto.randomUUID();
  const captureIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const [sourceOne, target, sourceTwo] = captureIds as [string, string, string];
  const encounterIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const startTimes = [0, 2_000, 4_000];
  const sourceUrl = "https://www.youtube.com/watch?v=abcdefghijk";
  const objectKey = (id: string) => `captures/2026/09/${id}/display.webp`;

  try {
    await runMigrations(db);

    await db.insert(schema.videoImports).values({
      id: videoImportId,
      sourceFilename: `merge-${videoImportId}.mp4`,
      subtitleSource: "upload",
      status: "completed",
      totalCues: 3,
      processedCues: 3,
    });
    await db.insert(schema.videoCues).values(captureIds.map((id, position) => ({
      id,
      videoImportId,
      position,
      startMs: startTimes[position]!,
      endMs: startTimes[position]! + 1_000,
      text: position === 0 ? "First caption line." : position === 1 ? "Second caption line." : "Third caption line.",
      status: "completed" as const,
    })));

    await db.insert(schema.captures).values([
      {
        id: sourceOne,
        kind: "image",
        status: "in_progress",
        objectKey: objectKey(sourceOne),
        mimeType: "image/webp",
        byteSize: 100,
        width: 1204,
        height: 540,
        subtitleStartMs: 0,
        subtitleEndMs: 1_000,
        contextText: "Source one context.",
        contextSource: "subtitle",
        translation: "Source one translation",
        personalNote: "Source one note",
        sourceUrl,
      },
      {
        id: target,
        kind: "image",
        status: "inbox",
        objectKey: objectKey(target),
        mimeType: "image/webp",
        byteSize: 100,
        width: 1204,
        height: 540,
        subtitleStartMs: 2_000,
        subtitleEndMs: 3_000,
        contextText: "Target context.",
        contextSource: "subtitle",
        translation: "Target translation",
        personalNote: "Target note",
        sourceUrl,
      },
      {
        id: sourceTwo,
        kind: "image",
        status: "curated",
        objectKey: objectKey(sourceTwo),
        mimeType: "image/webp",
        byteSize: 100,
        width: 1204,
        height: 540,
        subtitleStartMs: 4_000,
        subtitleEndMs: 5_000,
        translation: "Third translation",
        personalNote: "Third note",
        sourceUrl,
      },
    ]);

    await db.insert(schema.terms).values({
      id: termId,
      canonicalForm: `mergeable-${termId.slice(0, 8)}`,
      normalizedForm: `mergeable-${termId.slice(0, 8)}`,
      partOfSpeech: "adjective",
    });
    await db.insert(schema.encounters).values(captureIds.map((captureId, index) => ({
      id: encounterIds[index]!,
      captureId,
      termId,
      surfaceForm: "mergeable",
    })));

    for (const id of captureIds) {
      storage.objects.set(objectKey(id), {
        bytes: new Uint8Array([1, 2, 3]),
        metadata: { contentType: "image/webp" },
      });
    }

    const listed = await repository.list({ limit: 20, query: "Target context." });
    expect(listed.find((capture) => capture.id === target)).toMatchObject({
      videoImportId,
      videoCuePosition: 1,
    });

    const merged = await service.mergeFrames(target, [sourceTwo, sourceOne]);
    expect(merged.movedEncounterCount).toBe(2);
    expect(merged.capture.contextText).toBe("Source one context. Target context. Third caption line.");
    expect(merged.capture.translation).toBe("Target translation\n\n[00:00:00–00:00:01] Source one translation\n\n[00:00:04–00:00:05] Third translation");
    expect(merged.capture.personalNote).toBe("Target note\n\n[00:00:00–00:00:01] Source one note\n\n[00:00:04–00:00:05] Third note");
    expect(merged.capture.status).toBe("in_progress");
    expect(merged.capture.subtitleStartMs).toBe(0);
    expect(merged.capture.subtitleEndMs).toBe(5_000);
    expect(merged.capture.frameCount).toBe(3);
    expect(merged.capture.frames.map((frame) => frame.sourceCaptureId)).toEqual([sourceOne, target, sourceTwo]);
    expect(merged.capture.frames.map((frame) => frame.isPrimary)).toEqual([false, true, false]);

    const remainingCaptures = await db.select({ id: schema.captures.id }).from(schema.captures).where(inArray(schema.captures.id, captureIds));
    expect(remainingCaptures.map((row) => row.id)).toEqual([target]);

    const frames = await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target));
    expect(frames).toHaveLength(3);
    const sourceFrameIds = frames.filter((frame) => frame.sourceCaptureId !== target).map((frame) => frame.id);

    const movedEncounters = await db.select().from(schema.encounters).where(inArray(schema.encounters.id, encounterIds));
    expect(movedEncounters).toHaveLength(3);
    expect(movedEncounters.every((encounter) => encounter.captureId === target)).toBe(true);
    expect(movedEncounters.filter((encounter) => encounter.captureMediaId !== null).map((encounter) => encounter.captureMediaId).sort()).toEqual([...sourceFrameIds].sort());

    const split = await service.splitFrames(target);
    expect(split.restoredFrameCount).toBe(3);
    expect(split.capture.contextText).toBe("Target context.");
    expect(split.capture.translation).toBe("Target translation");
    expect(split.capture.personalNote).toBe("Target note");
    expect(split.capture.status).toBe("inbox");
    expect(split.capture.subtitleStartMs).toBe(2_000);
    expect(split.capture.subtitleEndMs).toBe(3_000);
    expect(split.capture.frames).toHaveLength(1);
    expect(split.capture.frames[0]?.id).toBe(target);

    const restored = await db.select({ id: schema.captures.id, status: schema.captures.status, contextText: schema.captures.contextText }).from(schema.captures).where(inArray(schema.captures.id, captureIds));
    expect(restored).toHaveLength(3);
    expect(restored.find((row) => row.id === sourceOne)).toMatchObject({ status: "in_progress", contextText: "Source one context." });
    expect(restored.find((row) => row.id === sourceTwo)).toMatchObject({ status: "curated", contextText: null });

    const restoredEncounters = await db.select().from(schema.encounters).where(inArray(schema.encounters.id, encounterIds));
    expect(restoredEncounters.find((encounter) => encounter.id === encounterIds[0])).toMatchObject({ captureId: sourceOne, captureMediaId: null });
    expect(restoredEncounters.find((encounter) => encounter.id === encounterIds[1])).toMatchObject({ captureId: target, captureMediaId: null });
    expect(restoredEncounters.find((encounter) => encounter.id === encounterIds[2])).toMatchObject({ captureId: sourceTwo, captureMediaId: null });
    expect(await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target))).toHaveLength(0);
    expect(await db.select().from(schema.captureMergeSnapshots).where(eq(schema.captureMergeSnapshots.captureId, target))).toHaveLength(0);

    await service.mergeFrames(target, [sourceOne, sourceTwo]);
    const jobs = await repository.deleteMany([target]);
    expect(new Set(jobs.map((job) => job.objectKey))).toEqual(new Set(captureIds.map(objectKey)));
    expect(await db.select().from(schema.captures).where(inArray(schema.captures.id, captureIds))).toHaveLength(0);
    expect(await db.select().from(schema.encounters).where(inArray(schema.encounters.id, encounterIds))).toHaveLength(0);
    expect(await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target))).toHaveLength(0);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.terms).where(eq(schema.terms.id, termId));
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, videoImportId));
    await client.close();
  }
}, 20_000);

integrationTest("merges timestamp-only moments and restores them when split after a still is generated", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const storage = new FakeObjectStorage();
  const service = new CaptureService(repository, storage, new FakeImageProcessor(), 60);

  const videoImportId = crypto.randomUUID();
  const captureIds = [crypto.randomUUID(), crypto.randomUUID()];
  const [source, target] = captureIds as [string, string];
  const sourceUrl = "https://www.youtube.com/watch?v=abcdefghijk";
  const generatedKey = `captures/2026/09/${target}/generated.webp`;

  try {
    await runMigrations(db);

    await db.insert(schema.videoImports).values({
      id: videoImportId,
      sourceFilename: `moments-${videoImportId}.mp4`,
      subtitleSource: "upload",
      status: "completed",
      totalCues: 2,
      processedCues: 2,
    });
    await db.insert(schema.videoCues).values(captureIds.map((id, position) => ({
      id,
      videoImportId,
      position,
      startMs: position * 2_000,
      endMs: position * 2_000 + 1_500,
      text: position === 0 ? "First moment." : "Second moment.",
      status: "completed" as const,
    })));
    await db.insert(schema.captures).values(captureIds.map((id, position) => ({
      id,
      kind: "moment" as const,
      status: "inbox" as const,
      objectKey: null,
      mimeType: null,
      byteSize: null,
      subtitleStartMs: position * 2_000,
      subtitleEndMs: position * 2_000 + 1_500,
      contextText: position === 0 ? "First moment." : "Second moment.",
      contextSource: "subtitle" as const,
      ocrStatus: "not_applicable" as const,
      sourceUrl,
    })));

    const merged = await service.mergeFrames(target, [source]);
    expect(merged.capture.kind).toBe("moment");
    expect(merged.capture.imageUrl).toBeNull();
    expect(merged.capture.frameCount).toBe(2);
    expect(merged.capture.frames).toHaveLength(2);
    expect(merged.capture.frames.every((frame) => frame.imageUrl === null)).toBe(true);
    expect(merged.capture.frames.every((frame) => frame.mimeType === null)).toBe(true);
    expect(merged.capture.contextText).toBe("First moment. Second moment.");
    expect(merged.capture.subtitleStartMs).toBe(0);
    expect(merged.capture.subtitleEndMs).toBe(3_500);

    const frames = await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target));
    expect(frames).toHaveLength(2);
    expect(frames.every((frame) => frame.objectKey === null && frame.mimeType === null && frame.byteSize === null)).toBe(true);

    await repository.requestFrames([target]);
    const [claim] = await repository.claimFrameRequests([target]);
    expect(claim).toBeDefined();
    storage.objects.set(generatedKey, {
      bytes: new Uint8Array([4, 5, 6]),
      metadata: { contentType: "image/webp" },
    });
    expect(await repository.completeFrame(target, {
      frameAttemptId: claim!.frameAttemptId,
      sourceUrl: claim!.sourceUrl,
      contextText: claim!.contextText,
      subtitleStartMs: claim!.subtitleStartMs,
      subtitleEndMs: claim!.subtitleEndMs,
      objectKey: generatedKey,
      originalFilename: "still.webp",
      byteSize: 3,
      width: 100,
      height: 50,
    })).toBe(true);

    const generated = await service.getById(target);
    expect(generated.kind).toBe("image");
    expect(generated.frames.find((frame) => frame.isPrimary)?.imageUrl).toContain("ttl=60");
    const primaryRow = await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target));
    expect(primaryRow.find((frame) => frame.isPrimary)?.objectKey).toBe(generatedKey);

    const split = await service.splitFrames(target);
    expect(split.capture.kind).toBe("moment");
    expect(split.capture.imageUrl).toBeNull();
    expect(split.capture.frameCount).toBe(0);
    expect(split.capture.frames).toEqual([]);
    expect(split.capture.contextText).toBe("Second moment.");
    expect(split.capture.subtitleStartMs).toBe(2_000);
    expect(split.capture.subtitleEndMs).toBe(3_500);

    const restoredTarget = await db.select().from(schema.captures).where(eq(schema.captures.id, target)).limit(1);
    expect(restoredTarget[0]).toMatchObject({
      kind: "moment",
      objectKey: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    });
    const restoredSource = await db.select().from(schema.captures).where(eq(schema.captures.id, source)).limit(1);
    expect(restoredSource[0]).toMatchObject({ kind: "moment", objectKey: null });
    expect(await db.select().from(schema.captureMedia).where(eq(schema.captureMedia.captureId, target))).toHaveLength(0);
    const deletionJobs = await db.select().from(schema.mediaDeletionJobs);
    expect(deletionJobs.map((job) => job.objectKey)).toContain(generatedKey);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.mediaDeletionJobs).where(eq(schema.mediaDeletionJobs.objectKey, generatedKey));
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, videoImportId));
    await client.close();
  }
}, 20_000);

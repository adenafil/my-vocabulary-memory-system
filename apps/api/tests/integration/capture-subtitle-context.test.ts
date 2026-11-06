import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("returns nearby cues only for captures that still exist", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const videoImportId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const subtitleImportId = crypto.randomUUID();
  const videoCueIds = Array.from({ length: 25 }, () => crypto.randomUUID());
  const subtitleCueIds = Array.from({ length: 5 }, () => crypto.randomUUID());

  try {
    await runMigrations(db);
    await db.insert(schema.videoImports).values({
      id: videoImportId,
      sourceFilename: `context-${videoImportId}.mp4`,
      subtitleSource: "upload",
      status: "completed",
      totalCues: 25,
      processedCues: 25,
    });
    await db.insert(schema.videoCues).values(videoCueIds.map((id, position) => ({
      id,
      videoImportId,
      position,
      startMs: position * 2_000,
      endMs: position * 2_000 + 1_500,
      text: `video cue ${position}`,
      status: "completed" as const,
    })));

    await db.insert(schema.captureUploadBatches).values({ id: batchId, expectedCount: 5 });
    await db.insert(schema.subtitleImports).values({
      id: subtitleImportId,
      uploadBatchId: batchId,
      originalFilename: "context.srt",
      status: "completed",
      totalCues: 5,
      importedCues: 5,
    });
    await db.insert(schema.subtitleCues).values(subtitleCueIds.map((id, position) => ({
      id,
      subtitleImportId,
      position,
      startMs: position * 2_000,
      endMs: position * 2_000 + 1_500,
      text: `subtitle cue ${position}`,
      status: "imported" as const,
    })));

    await db.insert(schema.captures).values([...videoCueIds, ...subtitleCueIds].map((id) => ({
      id,
      kind: "image" as const,
      status: "inbox" as const,
      objectKey: `captures/test/${id}/display.webp`,
      originalFilename: `${id}.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
    })));

    // Deleting a capture keeps its cue for import retry safety, but that cue
    // must stop appearing as nearby context or as a merge candidate.
    await db.delete(schema.captures).where(inArray(schema.captures.id, [videoCueIds[1]!, videoCueIds[4]!, subtitleCueIds[1]!]));

    const video = await repository.findSubtitleContext(videoCueIds[2]!, 2);
    expect(video).toEqual({
      source: "video",
      current: { id: videoCueIds[2]!, position: 2, startMs: 4_000, endMs: 5_500, text: "video cue 2", kind: "image" },
      previous: [
        { id: videoCueIds[0]!, position: 0, startMs: 0, endMs: 1_500, text: "video cue 0", kind: "image" },
      ],
      next: [
        { id: videoCueIds[3]!, position: 3, startMs: 6_000, endMs: 7_500, text: "video cue 3", kind: "image" },
        // Position 4 was deleted, so the requested window refills from position 5.
        { id: videoCueIds[5]!, position: 5, startMs: 10_000, endMs: 11_500, text: "video cue 5", kind: "image" },
      ],
    });

    const defaultWindow = await repository.findSubtitleContext(videoCueIds[24]!);
    expect(defaultWindow?.previous.map((cue) => cue.position)).toEqual([23, 22, 21]);
    expect(defaultWindow?.next).toEqual([]);

    const wideWindow = await repository.findSubtitleContext(videoCueIds[24]!, 19);
    expect(wideWindow?.previous.map((cue) => cue.position)).toEqual(
      Array.from({ length: 19 }, (_, index) => 23 - index),
    );

    const cappedWindow = await repository.findSubtitleContext(videoCueIds[24]!, 100);
    expect(cappedWindow?.previous).toHaveLength(19);

    const subtitle = await repository.findSubtitleContext(subtitleCueIds[0]!, 2);
    expect(subtitle).toEqual({
      source: "subtitle",
      current: { id: subtitleCueIds[0]!, position: 0, startMs: 0, endMs: 1_500, text: "subtitle cue 0", kind: "image" },
      previous: [],
      next: [
        { id: subtitleCueIds[2]!, position: 2, startMs: 4_000, endMs: 5_500, text: "subtitle cue 2", kind: "image" },
        { id: subtitleCueIds[3]!, position: 3, startMs: 6_000, endMs: 7_500, text: "subtitle cue 3", kind: "image" },
      ],
    });

    expect(await repository.findSubtitleContext(crypto.randomUUID())).toBeNull();
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [...videoCueIds, ...subtitleCueIds]));
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, videoImportId));
    await db.delete(schema.subtitleImports).where(eq(schema.subtitleImports.id, subtitleImportId));
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    await client.close();
  }
});

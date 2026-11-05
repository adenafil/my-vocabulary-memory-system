import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("reads nearby video and SRT cues for context stitching", async () => {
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
  const videoCueIds = Array.from({ length: 5 }, () => crypto.randomUUID());
  const subtitleCueIds = Array.from({ length: 5 }, () => crypto.randomUUID());

  try {
    await runMigrations(db);
    await db.insert(schema.videoImports).values({
      id: videoImportId,
      sourceFilename: `context-${videoImportId}.mp4`,
      subtitleSource: "upload",
      status: "completed",
      totalCues: 5,
      processedCues: 5,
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

    const video = await repository.findSubtitleContext(videoCueIds[2]!, 2);
    expect(video).toEqual({
      source: "video",
      current: { id: videoCueIds[2]!, position: 2, startMs: 4_000, endMs: 5_500, text: "video cue 2" },
      previous: [
        { id: videoCueIds[1]!, position: 1, startMs: 2_000, endMs: 3_500, text: "video cue 1" },
        { id: videoCueIds[0]!, position: 0, startMs: 0, endMs: 1_500, text: "video cue 0" },
      ],
      next: [
        { id: videoCueIds[3]!, position: 3, startMs: 6_000, endMs: 7_500, text: "video cue 3" },
        { id: videoCueIds[4]!, position: 4, startMs: 8_000, endMs: 9_500, text: "video cue 4" },
      ],
    });

    const subtitle = await repository.findSubtitleContext(subtitleCueIds[0]!, 2);
    expect(subtitle).toEqual({
      source: "subtitle",
      current: { id: subtitleCueIds[0]!, position: 0, startMs: 0, endMs: 1_500, text: "subtitle cue 0" },
      previous: [],
      next: [
        { id: subtitleCueIds[1]!, position: 1, startMs: 2_000, endMs: 3_500, text: "subtitle cue 1" },
        { id: subtitleCueIds[2]!, position: 2, startMs: 4_000, endMs: 5_500, text: "subtitle cue 2" },
      ],
    });

    expect(await repository.findSubtitleContext(crypto.randomUUID())).toBeNull();
  } finally {
    await db.delete(schema.videoImports).where(eq(schema.videoImports.id, videoImportId));
    await db.delete(schema.subtitleImports).where(eq(schema.subtitleImports.id, subtitleImportId));
    await db.delete(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId));
    await client.close();
  }
});

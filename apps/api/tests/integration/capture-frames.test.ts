import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import type { Database } from "../../src/db/client";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import {
  DrizzleCaptureRepository,
  type ClaimedFrameRequest,
  type CompleteFrameInput,
} from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;
const youtubeUrl = "https://www.youtube.com/watch?v=abcdefghijk";

function connect(): { client: SQL; db: Database } {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }
  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  return { client, db: drizzle({ client, schema }) };
}

async function insertMoment(
  db: Database,
  overrides: Partial<typeof schema.captures.$inferInsert> = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(schema.captures).values({
    id,
    kind: "moment",
    status: "inbox",
    sourceUrl: youtubeUrl,
    contextText: "Original context",
    subtitleStartMs: 1_000,
    subtitleEndMs: 2_000,
    frameStatus: "queued",
    frameRequestedAt: new Date(),
    ...overrides,
  });
  return id;
}

function completeInput(
  claimed: ClaimedFrameRequest,
  objectKey: string,
): CompleteFrameInput {
  return {
    frameAttemptId: claimed.frameAttemptId,
    sourceUrl: claimed.sourceUrl,
    contextText: claimed.contextText,
    subtitleStartMs: claimed.subtitleStartMs,
    subtitleEndMs: claimed.subtitleEndMs,
    objectKey,
    originalFilename: "frame.webp",
    byteSize: 10,
    width: 640,
    height: 360,
  };
}

integrationTest("rejects a frame when the capture fields changed during rendering", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const id = await insertMoment(db);
  try {
    const [claimed] = await repository.claimFrameRequests([id]);
    expect(claimed).toBeDefined();

    await db
      .update(schema.captures)
      .set({ contextText: "Edited while rendering" })
      .where(eq(schema.captures.id, id));

    const stored = await repository.completeFrame(
      id,
      completeInput(claimed!, `captures/test/${id}/frame.webp`),
    );
    expect(stored).toBe(false);

    const [row] = await db
      .select()
      .from(schema.captures)
      .where(eq(schema.captures.id, id));
    expect(row).toMatchObject({ kind: "moment", frameStatus: "processing" });
    expect(row?.objectKey).toBeNull();

    const failed = await repository.failFrame(id, claimed!.frameAttemptId, "changed");
    expect(failed).toBe(true);
    const [failedRow] = await db
      .select()
      .from(schema.captures)
      .where(eq(schema.captures.id, id));
    expect(failedRow).toMatchObject({ kind: "moment", frameStatus: "failed" });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [id]));
    await client.close();
  }
});

integrationTest("completes only the attempt that still owns the request", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const id = await insertMoment(db, { contextText: null });
  try {
    const [first] = await repository.claimFrameRequests([id]);
    expect(first).toBeDefined();

    // Simulate an expired lease and a second worker reclaiming the row.
    await db
      .update(schema.captures)
      .set({ frameStatus: "queued", frameAttemptId: null, frameAttemptedAt: null })
      .where(eq(schema.captures.id, id));
    const [second] = await repository.claimFrameRequests([id]);
    expect(second?.frameAttemptId).not.toBe(first!.frameAttemptId);

    const stale = await repository.completeFrame(
      id,
      completeInput(first!, `captures/test/${id}/stale.webp`),
    );
    expect(stale).toBe(false);

    const stored = await repository.completeFrame(
      id,
      completeInput(second!, `captures/test/${id}/current.webp`),
    );
    expect(stored).toBe(true);
    const [row] = await db
      .select()
      .from(schema.captures)
      .where(eq(schema.captures.id, id));
    expect(row).toMatchObject({
      kind: "image",
      frameStatus: null,
      objectKey: `captures/test/${id}/current.webp`,
    });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [id]));
    await client.close();
  }
});

integrationTest("renews the lease only for the attempt that owns the request", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const id = await insertMoment(db);
  try {
    const [claimed] = await repository.claimFrameRequests([id]);
    expect(claimed).toBeDefined();
    await db
      .update(schema.captures)
      .set({ frameAttemptedAt: new Date(Date.now() - 2 * 60 * 60_000) })
      .where(eq(schema.captures.id, id));

    // A different attempt cannot extend, and therefore cannot keep alive, a
    // claim it does not own.
    expect(await repository.renewFrameRequests([id], crypto.randomUUID())).toBe(0);
    expect(await repository.renewFrameRequests([id], claimed!.frameAttemptId)).toBe(1);

    await repository.resetInterruptedFrameRequests(new Date(Date.now() - 60 * 60_000));
    const [row] = await db
      .select()
      .from(schema.captures)
      .where(eq(schema.captures.id, id));
    expect(row).toMatchObject({
      frameStatus: "processing",
      frameAttemptId: claimed!.frameAttemptId,
    });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [id]));
    await client.close();
  }
});

integrationTest("resets only processing requests whose lease expired", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const freshId = await insertMoment(db, {
    frameStatus: "processing",
    frameAttemptedAt: new Date(),
    frameAttemptId: crypto.randomUUID(),
  });
  const staleId = await insertMoment(db, {
    frameStatus: "processing",
    frameAttemptedAt: new Date(Date.now() - 2 * 60 * 60_000),
    frameAttemptId: crypto.randomUUID(),
  });
  try {
    await runMigrations(db);
    const reset = await repository.resetInterruptedFrameRequests(
      new Date(Date.now() - 60 * 60_000),
    );
    expect(reset).toBe(1);

    const rows = await db
      .select()
      .from(schema.captures)
      .where(inArray(schema.captures.id, [freshId, staleId]));
    expect(rows.find((row) => row.id === freshId)).toMatchObject({
      frameStatus: "processing",
      frameAttemptId: expect.any(String),
    });
    expect(rows.find((row) => row.id === staleId)).toMatchObject({
      frameStatus: "queued",
      frameAttemptId: null,
    });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [freshId, staleId]));
    await client.close();
  }
});

integrationTest("releases only the claimed attempts back to the queue", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const releasedId = await insertMoment(db);
  const keptId = await insertMoment(db);
  try {
    const claimed = await repository.claimFrameRequests([releasedId, keptId]);
    expect(claimed).toHaveLength(2);
    // A second claim uses a different attempt id, so it must not release rows
    // owned by the first attempt.
    await db
      .update(schema.captures)
      .set({ frameStatus: "queued", frameAttemptId: null, frameAttemptedAt: null })
      .where(eq(schema.captures.id, keptId));
    const [reclaimed] = await repository.claimFrameRequests([keptId]);
    expect(reclaimed?.frameAttemptId).not.toBe(claimed[0]!.frameAttemptId);

    const released = await repository.releaseFrameRequests(
      [releasedId, keptId],
      claimed[0]!.frameAttemptId,
    );
    expect(released).toBe(1);

    const rows = await db
      .select()
      .from(schema.captures)
      .where(inArray(schema.captures.id, [releasedId, keptId]));
    expect(rows.find((row) => row.id === releasedId)).toMatchObject({
      frameStatus: "queued",
      frameAttemptId: null,
      frameAttemptedAt: null,
    });
    expect(rows.find((row) => row.id === keptId)).toMatchObject({
      frameStatus: "processing",
      frameAttemptId: reclaimed!.frameAttemptId,
    });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [releasedId, keptId]));
    await client.close();
  }
});

integrationTest("groups frames by capture in subtitle order", async () => {
  const { client, db } = connect();
  await runMigrations(db);
  const repository = new DrizzleCaptureRepository(db);
  const first = await insertMoment(db, { frameStatus: null });
  const second = await insertMoment(db, { frameStatus: null });
  const unrelated = await insertMoment(db, { frameStatus: null });

  const frame = (captureId: string, subtitleStartMs: number | null) => ({
    id: crypto.randomUUID(),
    captureId,
    sourceCaptureId: crypto.randomUUID(),
    isPrimary: false,
    subtitleStartMs,
    subtitleEndMs: subtitleStartMs === null ? null : subtitleStartMs + 1_000,
  });
  const firstLate = frame(first, 3_000);
  const firstEarly = frame(first, 1_000);
  const firstWithoutCue = frame(first, null);
  const secondOnly = frame(second, 2_000);
  await db.insert(schema.captureMedia).values([firstLate, firstEarly, firstWithoutCue, secondOnly]);

  try {
    const grouped = await repository.listFramesByCaptureIds([first, second, unrelated]);
    expect([...grouped.keys()].sort()).toEqual([first, second].sort());
    expect(grouped.get(first)?.map((row) => row.id)).toEqual([
      firstEarly.id,
      firstLate.id,
      firstWithoutCue.id,
    ]);
    expect(grouped.get(second)?.map((row) => row.id)).toEqual([secondOnly.id]);
    expect(grouped.has(unrelated)).toBeFalse();
    expect(await repository.listFramesByCaptureIds([])).toEqual(new Map());
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [first, second, unrelated]));
    await client.close();
  }
});

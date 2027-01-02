import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

function assertTestDatabase(url: string) {
  const databaseName = new URL(url).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }
}

integrationTest("detaches captures and upload batches from several sessions without losing encounters", async () => {
  if (!testDatabaseUrl) return;
  assertTestDatabase(testDatabaseUrl);

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureSessionRepository(db);
  const sessionIds = [crypto.randomUUID(), crypto.randomUUID()];
  const captureIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const batchIds = [crypto.randomUUID(), crypto.randomUUID()];
  const termId = crypto.randomUUID();
  const encounterIds = [crypto.randomUUID(), crypto.randomUUID()];
  const objectKeys = captureIds.map(id => `captures/test/${id}/display.webp`);
  const [firstSession, secondSession] = sessionIds as [string, string];
  const [firstCapture, secondCapture, looseCapture] = captureIds as [string, string, string];
  const [firstBatch, secondBatch] = batchIds as [string, string];

  try {
    await runMigrations(db);

    await db.insert(schema.captureSessions).values([
      {
        id: firstSession,
        name: "Detach one",
        sourceType: "Series",
        sourceTitle: "Show A",
        sourceDetail: "S01E01",
        sourceUrl: "https://example.test/show-a",
        encounteredAt: new Date("2026-03-01T10:00:00.000Z"),
      },
      {
        id: secondSession,
        name: "Detach two",
        sourceType: "Book",
        sourceTitle: "Book B",
        sourceDetail: "Chapter 2",
        sourceUrl: "https://example.test/book-b",
        encounteredAt: new Date("2026-03-02T10:00:00.000Z"),
      },
    ]);
    await db.insert(schema.captureUploadBatches).values([
      { id: firstBatch, captureSessionId: firstSession, expectedCount: 1 },
      { id: secondBatch, captureSessionId: secondSession, expectedCount: 1 },
    ]);
    await db.insert(schema.captures).values([
      {
        id: firstCapture,
        captureSessionId: firstSession,
        uploadBatchId: firstBatch,
        kind: "text",
        textContent: "A capture-specific title is kept.",
        status: "inbox",
        objectKey: null,
        sourceTitle: "Capture-specific title",
      },
      {
        id: secondCapture,
        captureSessionId: secondSession,
        uploadBatchId: secondBatch,
        kind: "image",
        status: "curated",
        objectKey: objectKeys[1]!,
        mimeType: "image/webp",
        byteSize: 10,
        sourceDetail: "Capture detail",
      },
      {
        id: looseCapture,
        kind: "text",
        textContent: "Not part of either session.",
        status: "inbox",
        objectKey: null,
      },
    ]);
    await db.insert(schema.terms).values({
      id: termId,
      canonicalForm: `detach-${termId.slice(0, 8)}`,
      normalizedForm: `detach-${termId.slice(0, 8)}`,
      partOfSpeech: "noun",
    });
    await db.insert(schema.encounters).values([
      { id: encounterIds[0]!, captureId: firstCapture, termId, surfaceForm: "detach" },
      { id: encounterIds[1]!, captureId: secondCapture, termId, surfaceForm: "detach" },
    ]);

    const missing = await repository.deleteMany([firstSession, crypto.randomUUID()], "detach");
    expect(missing).toBeNull();
    expect(await db.select({ id: schema.captureSessions.id }).from(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds))).toHaveLength(2);
    expect(await db.select({ id: schema.captures.id }).from(schema.captures).where(inArray(schema.captures.id, captureIds))).toHaveLength(3);

    const jobs = await repository.deleteMany(sessionIds, "detach");
    expect(jobs).toEqual([]);
    expect(await db.select({ id: schema.captureSessions.id }).from(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds))).toHaveLength(0);

    const remaining = await db.select().from(schema.captures).where(inArray(schema.captures.id, captureIds));
    expect(remaining).toHaveLength(3);
    expect(remaining.find(capture => capture.id === firstCapture)).toMatchObject({
      captureSessionId: null,
      sourceType: "Series",
      sourceTitle: "Capture-specific title",
      sourceDetail: "S01E01",
      sourceUrl: "https://example.test/show-a",
      encounteredAt: new Date("2026-03-01T10:00:00.000Z"),
    });
    expect(remaining.find(capture => capture.id === secondCapture)).toMatchObject({
      captureSessionId: null,
      sourceType: "Book",
      sourceTitle: "Book B",
      sourceDetail: "Capture detail",
      sourceUrl: "https://example.test/book-b",
      encounteredAt: new Date("2026-03-02T10:00:00.000Z"),
    });
    expect(remaining.find(capture => capture.id === looseCapture)).toMatchObject({ captureSessionId: null });

    const batches = await db.select().from(schema.captureUploadBatches).where(inArray(schema.captureUploadBatches.id, batchIds));
    expect(batches).toHaveLength(2);
    expect(batches.every(batch => batch.captureSessionId === null)).toBe(true);

    expect(await db.select({ id: schema.encounters.id }).from(schema.encounters).where(inArray(schema.encounters.id, encounterIds))).toHaveLength(2);
    expect(await db.select().from(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys))).toHaveLength(0);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds));
    await db.delete(schema.terms).where(eq(schema.terms.id, termId));
    await client.close();
  }
}, 20_000);

integrationTest("deletes several sessions atomically with all captures, frames, encounters, and media jobs", async () => {
  if (!testDatabaseUrl) return;
  assertTestDatabase(testDatabaseUrl);

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureSessionRepository(db);
  const sessionIds = [crypto.randomUUID(), crypto.randomUUID()];
  const captureIds = [crypto.randomUUID(), crypto.randomUUID()];
  const frameId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const termId = crypto.randomUUID();
  const encounterIds = [crypto.randomUUID(), crypto.randomUUID()];
  const [firstSession, secondSession] = sessionIds as [string, string];
  const [firstCapture, secondCapture] = captureIds as [string, string];
  const objectKeys = [0, 1, 2].map(index => `captures/test/${crypto.randomUUID()}-${index}/display.webp`);

  try {
    await runMigrations(db);

    await db.insert(schema.captureSessions).values([
      { id: firstSession, name: "Delete one" },
      { id: secondSession, name: "Delete two" },
    ]);
    await db.insert(schema.captureUploadBatches).values({ id: batchId, captureSessionId: firstSession, expectedCount: 1 });
    await db.insert(schema.captures).values([
      {
        id: firstCapture,
        captureSessionId: firstSession,
        uploadBatchId: batchId,
        kind: "image",
        status: "inbox",
        objectKey: objectKeys[0]!,
        mimeType: "image/webp",
        byteSize: 10,
      },
      {
        id: secondCapture,
        captureSessionId: secondSession,
        kind: "image",
        status: "inbox",
        objectKey: objectKeys[1]!,
        mimeType: "image/webp",
        byteSize: 10,
      },
    ]);
    await db.insert(schema.captureMedia).values({
      id: frameId,
      captureId: secondCapture,
      sourceCaptureId: secondCapture,
      isPrimary: true,
      objectKey: objectKeys[2]!,
      mimeType: "image/webp",
      byteSize: 10,
    });
    await db.insert(schema.terms).values({
      id: termId,
      canonicalForm: `delete-${termId.slice(0, 8)}`,
      normalizedForm: `delete-${termId.slice(0, 8)}`,
      partOfSpeech: "verb",
    });
    await db.insert(schema.encounters).values([
      { id: encounterIds[0]!, captureId: firstCapture, termId, surfaceForm: "delete" },
      { id: encounterIds[1]!, captureId: secondCapture, termId, surfaceForm: "delete" },
    ]);

    const missing = await repository.deleteMany([firstSession, crypto.randomUUID()], "delete");
    expect(missing).toBeNull();
    expect(await db.select({ id: schema.captureSessions.id }).from(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds))).toHaveLength(2);
    expect(await db.select({ id: schema.captures.id }).from(schema.captures).where(inArray(schema.captures.id, captureIds))).toHaveLength(2);
    expect(await db.select().from(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys))).toHaveLength(0);

    const jobs = await repository.deleteMany(sessionIds, "delete");
    expect(jobs).not.toBeNull();
    expect(new Set(jobs!.map(job => job.objectKey))).toEqual(new Set(objectKeys));

    const queuedJobs = await db.select().from(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.id, jobs!.map(job => job.jobId)));
    expect(new Set(queuedJobs.map(job => job.objectKey))).toEqual(new Set(objectKeys));
    expect(await db.select({ id: schema.captureSessions.id }).from(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds))).toHaveLength(0);
    expect(await db.select({ id: schema.captures.id }).from(schema.captures).where(inArray(schema.captures.id, captureIds))).toHaveLength(0);
    expect(await db.select({ id: schema.captureMedia.id }).from(schema.captureMedia).where(eq(schema.captureMedia.id, frameId))).toHaveLength(0);
    expect(await db.select({ id: schema.captureUploadBatches.id }).from(schema.captureUploadBatches).where(eq(schema.captureUploadBatches.id, batchId))).toHaveLength(0);
    expect(await db.select({ id: schema.encounters.id }).from(schema.encounters).where(inArray(schema.encounters.id, encounterIds))).toHaveLength(0);
    expect(await db.select({ id: schema.terms.id }).from(schema.terms).where(eq(schema.terms.id, termId))).toHaveLength(1);

    await db.delete(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.id, jobs!.map(job => job.jobId)));
  } finally {
    await db.delete(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, objectKeys));
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, sessionIds));
    await db.delete(schema.terms).where(eq(schema.terms.id, termId));
    await client.close();
  }
}, 20_000);

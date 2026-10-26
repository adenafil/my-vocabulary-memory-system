import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("selects and records OCR candidates atomically", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const pendingId = "00000000-0000-4000-8000-000000000201";
  const manualId = "00000000-0000-4000-8000-000000000202";
  const failedId = "00000000-0000-4000-8000-000000000203";
  const textId = "00000000-0000-4000-8000-000000000204";
  const racedId = "00000000-0000-4000-8000-000000000205";
  const ids = [pendingId, manualId, failedId, textId, racedId] as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captures).values([
      {
        id: pendingId,
        kind: "image",
        objectKey: `captures/test/${pendingId}/display.webp`,
        thumbnailObjectKey: `captures/test/${pendingId}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 1280,
        height: 574,
        contentHash: `hash-${pendingId}`,
      },
      {
        id: manualId,
        kind: "image",
        objectKey: `captures/test/${manualId}/display.webp`,
        thumbnailObjectKey: `captures/test/${manualId}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 1280,
        height: 574,
        contentHash: `hash-${manualId}`,
        contextText: "Already written by hand",
        contextSource: "manual",
        ocrStatus: "skipped",
      },
      {
        id: failedId,
        kind: "image",
        objectKey: `captures/test/${failedId}/display.webp`,
        thumbnailObjectKey: `captures/test/${failedId}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 1280,
        height: 574,
        contentHash: `hash-${failedId}`,
        ocrStatus: "failed",
      },
      {
        id: textId,
        kind: "text",
        textContent: "A saved passage",
        objectKey: null,
        thumbnailObjectKey: null,
        contentHash: null,
        ocrStatus: "not_applicable",
      },
      {
        id: racedId,
        kind: "image",
        objectKey: `captures/test/${racedId}/display.webp`,
        thumbnailObjectKey: `captures/test/${racedId}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 1280,
        height: 574,
        contentHash: `hash-${racedId}`,
      },
    ]);

    const candidates = await repository.listOcrCandidates({ limit: 10 });
    const candidateIds = candidates.map((candidate) => candidate.id);
    expect(candidateIds).toContain(pendingId);
    expect(candidateIds).toContain(racedId);
    expect(candidateIds).not.toContain(manualId);
    expect(candidateIds).not.toContain(failedId);
    expect(candidateIds).not.toContain(textId);

    expect(await repository.listOcrCandidates({ limit: 10, captureId: failedId })).toEqual([]);
    const retried = await repository.listOcrCandidates({ limit: 10, retryFailed: true, captureId: failedId });
    expect(retried.map((candidate) => candidate.id)).toEqual([failedId]);

    const applied = await repository.recordOcrResult(pendingId, {
      status: "applied",
      text: "I need a new plan.",
      confidence: 92,
      weakWords: 0,
      attemptedAt: new Date("2026-10-26T00:00:00Z"),
      applyToContext: true,
    });
    expect(applied).toMatchObject({ ocrStatus: "applied", contextApplied: true });
    const pendingCapture = await repository.findById(pendingId);
    expect(pendingCapture).toMatchObject({
      contextText: "I need a new plan.",
      contextSource: "ocr",
      ocrStatus: "applied",
      ocrText: "I need a new plan.",
      ocrConfidence: 92,
      ocrWeakWords: 0,
    });

    // The owner types Context while OCR is still running. The reading must be
    // stored as a suggestion, never as the value that replaces their sentence.
    await db
      .update(schema.captures)
      .set({ contextText: "Typed by the owner", contextSource: "manual" })
      .where(inArray(schema.captures.id, [racedId]));
    const raced = await repository.recordOcrResult(racedId, {
      status: "applied",
      text: "OCR reading",
      confidence: 90,
      weakWords: 0,
      attemptedAt: new Date("2026-10-26T00:00:00Z"),
      applyToContext: true,
    });
    expect(raced).toMatchObject({ ocrStatus: "suggested", contextApplied: false });
    expect((await repository.findById(racedId))?.contextText).toBe("Typed by the owner");

    const dismissed = await repository.recordOcrResult(pendingId, {
      status: "suggested",
      text: "Another reading",
      confidence: 50,
      weakWords: 1,
      attemptedAt: new Date("2026-10-26T00:00:00Z"),
      applyToContext: false,
    });
    expect(dismissed).toBeNull();
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, ids));
    await client.close();
  }
});

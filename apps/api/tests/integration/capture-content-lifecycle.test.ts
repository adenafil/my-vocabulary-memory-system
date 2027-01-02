import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const pdfSpans = [
  { x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" },
];

integrationTest("replaces and clears capture content atomically in PostgreSQL", async () => {
  if (!testDatabaseUrl) return;
  const replacementHash = `image-replacement-hash-${crypto.randomUUID()}`;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const storage = new FakeObjectStorage();
  const imageProcessor = new FakeImageProcessor();
  const service = new CaptureService(repository, storage, imageProcessor, 60);

  const ids = {
    image: crypto.randomUUID(),
    text: crypto.randomUUID(),
    job: crypto.randomUUID(),
    duplicate: crypto.randomUUID(),
    target: crypto.randomUUID(),
    merged: crypto.randomUUID(),
    term: crypto.randomUUID(),
    imageEncounter: crypto.randomUUID(),
    textEncounter: crypto.randomUUID(),
  };
  const objectKeys = {
    image: `captures/test/${ids.image}/display.webp`,
    job: `captures/test/${ids.job}/display.webp`,
    jobReplacement: `captures/test/${ids.job}/display-v2.webp`,
    duplicate: `captures/test/${ids.duplicate}/display.webp`,
    target: `captures/test/${ids.target}/display.webp`,
    merged: `captures/test/${ids.merged}/display.webp`,
    mergedOther: `captures/test/${ids.merged}/other.webp`,
  };
  const trackedObjectKeys = Object.values(objectKeys);
  const trackedCaptureIds = [ids.image, ids.text, ids.job, ids.duplicate, ids.target, ids.merged];

  try {
    await runMigrations(db);
    const curatedAt = new Date("2026-08-01T00:00:00.000Z");

    await db.insert(schema.terms).values({
      id: ids.term,
      canonicalForm: `lifecycle-${ids.term.slice(0, 8)}`,
      normalizedForm: `lifecycle-${ids.term.slice(0, 8)}`,
      partOfSpeech: "noun",
    });
    await db.insert(schema.captures).values({
      id: ids.image,
      kind: "image",
      status: "curated",
      objectKey: objectKeys.image,
      originalFilename: "original.jpg",
      mimeType: "image/webp",
      byteSize: 42,
      width: 1204,
      height: 540,
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello",
      pdfTextSpans: pdfSpans,
      mediaVersion: 1,
      contentHash: `image-original-${ids.image}`,
      contextText: "Context stays.",
      contextSource: "manual",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
      encounteredAt: new Date("2026-07-01T10:00:00.000Z"),
      curatedAt,
      ocrStatus: "skipped",
      ocrText: "Old OCR",
      ocrConfidence: 90,
      ocrWeakWords: 1,
      ocrAttemptedAt: new Date("2026-07-02T10:00:00.000Z"),
    });
    await storage.put(objectKeys.image, new Uint8Array([1, 2, 3]), { contentType: "image/webp" });
    const imageThread = (await repository.saveThreadItems(ids.image, [{ text: "First paragraph." }]))!;
    await db.insert(schema.encounters).values({
      id: ids.imageEncounter,
      captureId: ids.image,
      threadItemId: imageThread[0]!.id,
      termId: ids.term,
      surfaceForm: "lifecycle",
    });

    // Replacement updates the image, resets PDF/OCR fields, clears the Thread,
    // preserves metadata, and keeps the encounter at capture level.
    imageProcessor.queueContentHashes(replacementHash);
    const replaced = await service.replaceImage(ids.image, {
      bytes: jpeg,
      contentType: "image/jpeg",
      originalFilename: "replacement.jpg",
    });
    expect(replaced).toMatchObject({
      id: ids.image,
      status: "curated",
      mimeType: "image/webp",
      byteSize: 12,
      width: 1204,
      height: 540,
      duplicate: false,
    });
    const [replacedRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.image));
    expect(replacedRow?.objectKey).toMatch(new RegExp(`/${ids.image}/display-v2-[0-9a-f-]+\\.webp$`));
    const imageReplacementV2 = replacedRow!.objectKey!;
    trackedObjectKeys.push(imageReplacementV2);
    expect(replacedRow).toMatchObject({
      id: ids.image,
      status: "curated",
      kind: "image",
      originalFilename: "replacement.jpg",
      mimeType: "image/webp",
      byteSize: 12,
      width: 1204,
      height: 540,
      mediaVersion: 2,
      contentHash: replacementHash,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
      ocrText: null,
      ocrConfidence: null,
      ocrWeakWords: null,
      ocrAttemptedAt: null,
      contextText: "Context stays.",
      contextSource: "manual",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
    });
    expect(replacedRow!.encounteredAt?.toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(replacedRow!.curatedAt?.toISOString()).toBe(curatedAt.toISOString());
    expect(await storage.exists(objectKeys.image)).toBe(false);
    expect(await storage.exists(imageReplacementV2)).toBe(true);
    const imageThreadAfterReplace = await db
      .select()
      .from(schema.captureThreadItems)
      .where(eq(schema.captureThreadItems.captureId, ids.image));
    expect(imageThreadAfterReplace).toHaveLength(0);
    const [imageEncounterAfterReplace] = await db
      .select()
      .from(schema.encounters)
      .where(eq(schema.encounters.id, ids.imageEncounter));
    expect(imageEncounterAfterReplace).toMatchObject({
      captureId: ids.image,
      threadItemId: null,
      termId: ids.term,
    });

    // Clearing removes the stored image and content fields in place while
    // keeping metadata and the page-level encounter.
    const cleared = await service.clearContent(ids.image);
    expect(cleared.capture).toMatchObject({
      id: ids.image,
      status: "curated",
      hasContent: false,
      textContent: null,
      imageUrl: null,
      ocrStatus: "pending",
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceTitle: "Source title",
    });
    const [clearedRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.image));
    expect(clearedRow).toMatchObject({
      objectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      mediaVersion: 2,
      contentHash: null,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
      ocrText: null,
      status: "curated",
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
    });
    expect(await storage.exists(imageReplacementV2)).toBe(false);
    const [imageEncounterAfterClear] = await db
      .select()
      .from(schema.encounters)
      .where(eq(schema.encounters.id, ids.imageEncounter));
    expect(imageEncounterAfterClear).toMatchObject({ captureId: ids.image, threadItemId: null });

    // The cleared content hash is null, so the same bytes can fill the capture again.
    imageProcessor.queueContentHashes(replacementHash);
    const refilled = await service.replaceImage(ids.image, {
      bytes: jpeg,
      contentType: "image/jpeg",
      originalFilename: "refill.jpg",
    });
    expect(refilled).toMatchObject({ id: ids.image, duplicate: false });
    const [refilledRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.image));
    expect(refilledRow?.objectKey).toMatch(new RegExp(`/${ids.image}/display-v3-[0-9a-f-]+\\.webp$`));
    const imageReplacementV3 = refilledRow!.objectKey!;
    trackedObjectKeys.push(imageReplacementV3);
    expect(refilledRow).toMatchObject({
      mediaVersion: 3,
      contentHash: replacementHash,
      status: "curated",
    });
    expect(await storage.exists(imageReplacementV3)).toBe(true);

    // Repository transactions queue the previous object key for deletion.
    await db.insert(schema.captures).values({
      id: ids.job,
      kind: "image",
      objectKey: objectKeys.job,
      originalFilename: "job.jpg",
      mimeType: "image/webp",
      byteSize: 42,
      width: 100,
      height: 100,
      mediaVersion: 1,
      contentHash: `job-original-${ids.job}`,
    });
    const jobResult = await repository.replaceCaptureImage(ids.job, {
      objectKey: objectKeys.jobReplacement,
      originalFilename: "job-2.jpg",
      mimeType: "image/webp",
      byteSize: 20,
      width: 100,
      height: 100,
      mediaVersion: 2,
      contentHash: `job-replacement-${ids.job}`,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
    });
    expect(jobResult.kind).toBe("replaced");
    if (jobResult.kind !== "replaced") throw new Error("Expected replacement result.");
    expect(jobResult.deletionJobs).toEqual([expect.objectContaining({ objectKey: objectKeys.job })]);
    const jobs = await db
      .select()
      .from(schema.mediaDeletionJobs)
      .where(eq(schema.mediaDeletionJobs.objectKey, objectKeys.job));
    expect(jobs).toHaveLength(1);
    await repository.completeDeletionJobs(jobResult.deletionJobs.map((job) => job.jobId));

    // Duplicate content hash in another capture is reported without mutating
    // the target or queuing its old object.
    await db.insert(schema.captures).values([
      {
        id: ids.duplicate,
        kind: "image",
        objectKey: objectKeys.duplicate,
        mimeType: "image/webp",
        byteSize: 10,
        width: 10,
        height: 10,
        contentHash: `duplicate-${ids.duplicate}`,
      },
      {
        id: ids.target,
        kind: "image",
        objectKey: objectKeys.target,
        mimeType: "image/webp",
        byteSize: 10,
        width: 10,
        height: 10,
        contentHash: `target-${ids.target}`,
      },
    ]);
    const duplicateResult = await repository.replaceCaptureImage(ids.target, {
      objectKey: `captures/test/${ids.target}/display-v2.webp`,
      originalFilename: "duplicate.jpg",
      mimeType: "image/webp",
      byteSize: 10,
      width: 10,
      height: 10,
      mediaVersion: 2,
      contentHash: `duplicate-${ids.duplicate}`,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
    });
    expect(duplicateResult).toEqual({
      kind: "duplicate",
      duplicate: expect.objectContaining({ id: ids.duplicate }),
    });
    const [targetRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.target));
    expect(targetRow).toMatchObject({
      objectKey: objectKeys.target,
      mediaVersion: 1,
      contentHash: `target-${ids.target}`,
    });
    const targetJobs = await db
      .select()
      .from(schema.mediaDeletionJobs)
      .where(eq(schema.mediaDeletionJobs.objectKey, objectKeys.target));
    expect(targetJobs).toHaveLength(0);

    // Text clearing and refilling preserve metadata and fall encounters back
    // to page level; replacing text also drops Thread paragraphs.
    await db.insert(schema.captures).values({
      id: ids.text,
      kind: "text",
      status: "inbox",
      textContent: "Original text.",
      contextText: "Text context.",
      contextSource: "manual",
      translation: "Terjemahan teks.",
      personalNote: "Catatan teks.",
      sourceType: "article",
      sourceTitle: "Text source",
      sourceUrl: "https://example.com/text",
      ocrStatus: "not_applicable",
    });
    const textThread = (await repository.saveThreadItems(ids.text, [{ text: "Text paragraph." }]))!;
    await db.insert(schema.encounters).values({
      id: ids.textEncounter,
      captureId: ids.text,
      threadItemId: textThread[0]!.id,
      termId: ids.term,
      surfaceForm: "lifecycle",
    });
    const clearedText = await service.clearContent(ids.text);
    expect(clearedText.capture).toMatchObject({
      id: ids.text,
      kind: "text",
      status: "in_progress",
      hasContent: false,
      textContent: null,
      contextText: "Text context.",
      translation: "Terjemahan teks.",
      personalNote: "Catatan teks.",
      sourceTitle: "Text source",
    });
    const [clearedTextRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.text));
    expect(clearedTextRow).toMatchObject({
      textContent: null,
      status: "in_progress",
      contextText: "Text context.",
      translation: "Terjemahan teks.",
      personalNote: "Catatan teks.",
      sourceType: "article",
      sourceTitle: "Text source",
      sourceUrl: "https://example.com/text",
    });
    const textThreadAfterClear = await db
      .select()
      .from(schema.captureThreadItems)
      .where(eq(schema.captureThreadItems.captureId, ids.text));
    expect(textThreadAfterClear).toHaveLength(0);
    const [textEncounterAfterClear] = await db
      .select()
      .from(schema.encounters)
      .where(eq(schema.encounters.id, ids.textEncounter));
    expect(textEncounterAfterClear).toMatchObject({ captureId: ids.text, threadItemId: null });

    await service.update(ids.text, { textContent: "Refilled text." });
    const [refilledTextRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.text));
    expect(refilledTextRow).toMatchObject({ textContent: "Refilled text.", status: "in_progress" });
    await repository.saveThreadItems(ids.text, [{ text: "Another paragraph." }]);
    await service.update(ids.text, { textContent: "Second version." });
    const textThreadAfterReplace = await db
      .select()
      .from(schema.captureThreadItems)
      .where(eq(schema.captureThreadItems.captureId, ids.text));
    expect(textThreadAfterReplace).toHaveLength(0);

    // Merged captures are rejected by the service using the real frame count.
    await db.insert(schema.captures).values({
      id: ids.merged,
      kind: "image",
      objectKey: objectKeys.merged,
      mimeType: "image/webp",
      byteSize: 10,
      width: 10,
      height: 10,
      contentHash: `merged-${ids.merged}`,
    });
    const [primaryFrameId, secondaryFrameId] = [crypto.randomUUID(), crypto.randomUUID()];
    await db.insert(schema.captureMedia).values([
      {
        id: primaryFrameId,
        captureId: ids.merged,
        sourceCaptureId: ids.merged,
        isPrimary: true,
        objectKey: objectKeys.merged,
        mimeType: "image/webp",
        byteSize: 10,
        width: 10,
        height: 10,
      },
      {
        id: secondaryFrameId,
        captureId: ids.merged,
        sourceCaptureId: crypto.randomUUID(),
        isPrimary: false,
        objectKey: objectKeys.mergedOther,
        mimeType: "image/webp",
        byteSize: 10,
        width: 10,
        height: 10,
      },
    ]);
    let replaceError: unknown = null;
    try {
      await service.replaceImage(ids.merged, {
        bytes: jpeg,
        contentType: "image/jpeg",
        originalFilename: "merged.jpg",
      });
    } catch (error) {
      replaceError = error;
    }
    expect(replaceError).toMatchObject({ code: "CAPTURE_CONTENT_MERGED", status: 409 });
    let clearError: unknown = null;
    try {
      await service.clearContent(ids.merged);
    } catch (error) {
      clearError = error;
    }
    expect(clearError).toMatchObject({ code: "CAPTURE_CONTENT_MERGED", status: 409 });
    const [mergedRow] = await db.select().from(schema.captures).where(eq(schema.captures.id, ids.merged));
    expect(mergedRow).toMatchObject({ objectKey: objectKeys.merged, mediaVersion: 1 });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, trackedCaptureIds));
    await db.delete(schema.terms).where(eq(schema.terms.id, ids.term));
    await db.delete(schema.mediaDeletionJobs).where(inArray(schema.mediaDeletionJobs.objectKey, trackedObjectKeys));
    await client.close();
  }
}, 30_000);

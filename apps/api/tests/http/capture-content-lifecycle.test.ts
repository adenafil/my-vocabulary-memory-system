import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

type CaptureJson = {
  id: string;
  kind: string;
  status: string;
  hasContent: boolean;
  textContent: string | null;
  imageUrl: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  contextText: string | null;
  contextSource: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  uploadedAt: string;
  curatedAt: string | null;
  ocrStatus: string;
  ocrText: string | null;
  ocrConfidence: number | null;
  ocrWeakWords: number | null;
  pdfPageNumber: number | null;
  pdfPageCount: number | null;
  pdfDocumentName: string | null;
  pdfPageText: string | null;
  pdfTextSpans: unknown;
  threadItems: Array<{ id: string; position: number; text: string }>;
  encounters: Array<{ id: string; threadItemId: string | null; termId: string }>;
};

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const imageProcessor = new FakeImageProcessor();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const captureService = new CaptureService(captures, storage, imageProcessor, 60, encounters);
const encounterService = new EncounterService(encounters, captures, terms);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  encounterService,
  termService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
spyOn(console, "error").mockImplementation(() => {});
let cookie = "";

const replacementJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const pdfSpans = [
  { x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" },
  { x: 0.1, y: 0.17, width: 0.3, height: 0.05, text: "World" },
];

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4_096,
      timeCost: 1,
    }),
  });
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }),
  });
  cookie = response.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear();
  captures.threadItems.clear();
  captures.frames.clear();
  captures.mergeSnapshots.clear();
  captures.deletionJobs.length = 0;
  encounters.encounters.clear();
  terms.terms.clear();
  storage.reset();
  imageProcessor.lastMaximumDimension = null;
});

async function seedImage(overrides: Partial<Parameters<FakeCaptureRepository["create"]>[0]> & Record<string, unknown> = {}) {
  const id = (overrides.id as string | undefined) ?? crypto.randomUUID();
  const objectKey = (overrides.objectKey as string | null | undefined) ?? `captures/2026/01/${id}/display.webp`;
  await captures.create({
    id,
    kind: "image",
    textContent: null,
    objectKey,
    originalFilename: "original.jpg",
    mimeType: "image/webp",
    byteSize: 42,
    width: 1204,
    height: 540,
    mediaVersion: 1,
    contentHash: `hash-${id}`,
    ...overrides,
  });
  const curatedAt = new Date("2026-08-01T00:00:00.000Z");
  captures.captures.set(id, {
    ...captures.captures.get(id)!,
    ...(overrides as Record<string, unknown>),
    curatedAt: overrides.status === "curated" ? curatedAt : null,
  });
  if (objectKey) {
    storage.objects.set(objectKey, {
      bytes: new Uint8Array([1, 2, 3]),
      metadata: { contentType: "image/webp" },
    });
  }
  return captures.captures.get(id)!;
}

async function seedText(overrides: Record<string, unknown> = {}) {
  const id = (overrides.id as string | undefined) ?? crypto.randomUUID();
  await captures.create({
    id,
    kind: "text",
    textContent: (overrides.textContent as string | undefined) ?? "Original text.",
    objectKey: null,
    originalFilename: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    mediaVersion: 1,
    contentHash: null,
  });
  captures.captures.set(id, {
    ...captures.captures.get(id)!,
    ...(overrides as Record<string, unknown>),
  });
  return captures.captures.get(id)!;
}

function imageForm(file = new File([replacementJpeg], "replacement.jpg", { type: "image/jpeg" })) {
  const form = new FormData();
  form.set("image", file);
  return form;
}

function pdfForm(overrides: { pageNumber?: number; pageCount?: number; documentName?: string; pageText?: string } = {}) {
  const form = imageForm();
  form.set("pdfPageNumber", String(overrides.pageNumber ?? 2));
  form.set("pdfPageCount", String(overrides.pageCount ?? 5));
  form.set("pdfDocumentName", overrides.documentName ?? "Annual Report");
  form.set("pdfPageText", overrides.pageText ?? "Hello\nWorld");
  form.set("pdfTextSpans", JSON.stringify(pdfSpans));
  return form;
}

function replaceImage(captureId: string, form: FormData) {
  return app.request(`/api/v1/captures/${captureId}/image`, {
    method: "PUT",
    headers: { cookie },
    body: form,
  });
}

function clearContent(captureId: string) {
  return app.request(`/api/v1/captures/${captureId}/content`, {
    method: "DELETE",
    headers: { cookie },
  });
}

function getCapture(captureId: string) {
  return app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
}

async function addThreadAndEncounter(captureId: string) {
  const termResponse = await app.request("/api/v1/terms", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ canonicalForm: `term-${captureId.slice(0, 8)}`, partOfSpeech: "noun" }),
  });
  const term = (await termResponse.json() as { term: { id: string } }).term;
  const threadResponse = await app.request(`/api/v1/captures/${captureId}/thread`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ items: [{ text: "First paragraph." }, { text: "Second paragraph." }] }),
  });
  expect(threadResponse.status).toBe(200);
  const thread = await threadResponse.json() as { capture: { threadItems: Array<{ id: string }> } };
  const threadItemId = thread.capture.threadItems[0]!.id;
  const encounterResponse = await app.request(`/api/v1/captures/${captureId}/encounters`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ termId: term.id, threadItemId, surfaceForm: "term" }),
  });
  expect(encounterResponse.status).toBe(201);
  return { termId: term.id, threadItemId };
}

describe("capture content lifecycle API", () => {
  test("requires authentication for image replacement and content clearing", async () => {
    const capture = await seedImage();
    expect((await app.request(`/api/v1/captures/${capture.id}/image`, { method: "PUT", body: imageForm() })).status).toBe(401);
    expect((await app.request(`/api/v1/captures/${capture.id}/content`, { method: "DELETE" })).status).toBe(401);
  });

  test("replaces an image in place while keeping metadata and page-level encounters", async () => {
    const capture = await seedImage({
      status: "curated",
      contextText: "Context stays.",
      contextSource: "manual",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
      encounteredAt: new Date("2026-07-01T10:00:00.000Z"),
      ocrStatus: "applied",
      ocrText: "Old OCR",
      ocrConfidence: 90,
      ocrWeakWords: 1,
      ocrAttemptedAt: new Date("2026-07-02T10:00:00.000Z"),
    });
    const before = captures.captures.get(capture.id)!;
    const oldObjectKey = before.objectKey!;
    const { threadItemId } = await addThreadAndEncounter(capture.id);
    const encounterBefore = [...encounters.encounters.values()][0]!;
    expect(encounterBefore.threadItemId).toBe(threadItemId);

    imageProcessor.queueContentHashes("replacement-hash");
    const response = await replaceImage(capture.id, imageForm());
    expect(response.status).toBe(200);
    const body = await response.json() as {
      capture: Record<string, unknown> & { id: string; status: string; width: number; height: number };
      duplicate: boolean;
    };
    expect(body).toMatchObject({
      duplicate: false,
      capture: {
        id: capture.id,
        status: "curated",
        mimeType: "image/webp",
        byteSize: 12,
        width: 1204,
        height: 540,
      },
    });

    const updated = captures.captures.get(capture.id)!;
    expect(updated.objectKey).not.toBe(oldObjectKey);
    expect(updated.objectKey).toMatch(/\/display-v2-[0-9a-f-]+\.webp$/);
    expect(updated).toMatchObject({
      status: "curated",
      mediaVersion: 2,
      contentHash: "replacement-hash",
      originalFilename: "replacement.jpg",
      mimeType: "image/webp",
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
      uploadedAt: before.uploadedAt,
      curatedAt: before.curatedAt,
    });
    expect(updated.encounteredAt?.toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(storage.objects.has(oldObjectKey)).toBe(false);
    expect(storage.objects.has(updated.objectKey!)).toBe(true);
    expect(captures.threadItems.get(capture.id) ?? []).toHaveLength(0);

    const { capture: detail } = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(detail).toMatchObject({
      kind: "image",
      hasContent: true,
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceTitle: "Source title",
    });
    expect(decodeURIComponent(detail.imageUrl!)).toContain(updated.objectKey!);
    expect(detail.threadItems).toEqual([]);
    expect(detail.encounters).toHaveLength(1);
    expect(detail.encounters[0]).toMatchObject({ id: encounterBefore.id, threadItemId: null });
  });

  test("moves an inbox capture to in_progress when replacing or clearing content", async () => {
    const replacedCapture = await seedImage({ status: "inbox" });
    imageProcessor.queueContentHashes("inbox-replacement");
    const replaced = await replaceImage(replacedCapture.id, imageForm());
    expect(replaced.status).toBe(200);
    expect((await replaced.json() as { capture: { status: string } }).capture.status).toBe("in_progress");

    const clearedCapture = await seedImage({ status: "inbox" });
    const cleared = await clearContent(clearedCapture.id);
    expect(cleared.status).toBe(200);
    expect((await cleared.json() as { capture: { status: string; hasContent: boolean } }).capture).toMatchObject({
      status: "in_progress",
      hasContent: false,
    });
  });

  test("clears image content in place and allows new content afterwards", async () => {
    const capture = await seedImage({
      status: "curated",
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: pdfSpans,
      ocrStatus: "skipped",
      ocrText: "Old OCR",
      ocrConfidence: 90,
      ocrWeakWords: 1,
      ocrAttemptedAt: new Date("2026-07-02T10:00:00.000Z"),
      contextText: "Context stays.",
      contextSource: "manual",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
      encounteredAt: new Date("2026-07-01T10:00:00.000Z"),
    });
    const before = captures.captures.get(capture.id)!;
    const oldObjectKey = before.objectKey!;
    const { threadItemId } = await addThreadAndEncounter(capture.id);
    const encounterId = [...encounters.encounters.values()][0]!.id;
    expect(encounters.encounters.get(encounterId)?.threadItemId).toBe(threadItemId);

    const response = await clearContent(capture.id);
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: CaptureJson };
    expect(body.capture).toMatchObject({
      id: capture.id,
      kind: "image",
      status: "curated",
      hasContent: false,
      textContent: null,
      imageUrl: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
      ocrText: null,
      ocrConfidence: null,
      ocrWeakWords: null,
    });
    expect(body.capture.uploadedAt).toBe(before.uploadedAt.toISOString());
    expect(body.capture.curatedAt).toBe(before.curatedAt!.toISOString());
    expect(body.capture.threadItems).toEqual([]);
    expect(body.capture.encounters).toHaveLength(1);
    expect(body.capture.encounters[0]).toMatchObject({ id: encounterId, threadItemId: null });

    const stored = captures.captures.get(capture.id)!;
    expect(stored).toMatchObject({
      objectKey: null,
      contentHash: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      mediaVersion: 1,
    });
    expect(storage.objects.has(oldObjectKey)).toBe(false);
    expect((await app.request(`/api/v1/captures/${capture.id}/image`, { headers: { cookie } })).status).toBe(404);

    // The content hash is cleared, so even the same bytes can fill the capture again.
    imageProcessor.queueContentHashes("refill-hash");
    const refill = await replaceImage(capture.id, imageForm());
    expect(refill.status).toBe(200);
    expect(await refill.json()).toMatchObject({
      duplicate: false,
      capture: { id: capture.id, status: "curated", width: 1204, height: 540 },
    });
    const refilledObjectKey = captures.captures.get(capture.id)?.objectKey;
    expect(refilledObjectKey).toMatch(/\/display-v2-[0-9a-f-]+\.webp$/);
    expect(captures.captures.get(capture.id)).toMatchObject({
      objectKey: refilledObjectKey,
      contentHash: "refill-hash",
      mediaVersion: 2,
      status: "curated",
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceTitle: "Source title",
    });
    expect(encounters.encounters.get(encounterId)).toMatchObject({ captureId: capture.id, threadItemId: null });
    const { capture: refilledDetail } = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(refilledDetail).toMatchObject({ hasContent: true });
    expect(decodeURIComponent(refilledDetail.imageUrl!)).toContain(refilledObjectKey!);
  });

  test("idempotently clears already empty content without extra storage work", async () => {
    const capture = await seedImage();
    const oldObjectKey = capture.objectKey!;
    expect((await clearContent(capture.id)).status).toBe(200);
    const objectsAfterFirstClear = storage.objects.size;
    const repeated = await clearContent(capture.id);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ capture: { id: capture.id, hasContent: false } });
    expect(storage.objects.has(oldObjectKey)).toBe(false);
    expect(storage.objects.size).toBe(objectsAfterFirstClear);
  });

  test("replaces PDF metadata and clears it when replacing with a plain image", async () => {
    const capture = await seedImage();
    const oldObjectKey = capture.objectKey!;
    const pdfResponse = await replaceImage(capture.id, pdfForm());
    expect(pdfResponse.status).toBe(200);
    expect(imageProcessor.lastMaximumDimension).toBe(2_000);
    expect(captures.captures.get(capture.id)).toMatchObject({
      mediaVersion: 2,
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: pdfSpans,
      ocrStatus: "skipped",
    });
    expect(storage.objects.has(oldObjectKey)).toBe(false);

    const secondPdf = await replaceImage(capture.id, pdfForm({
      pageNumber: 3,
      pageCount: 6,
      documentName: "Updated Report",
      pageText: "Next page",
    }));
    expect(secondPdf.status).toBe(200);
    expect(captures.captures.get(capture.id)).toMatchObject({
      mediaVersion: 3,
      pdfPageNumber: 3,
      pdfPageCount: 6,
      pdfDocumentName: "Updated Report",
      pdfPageText: "Next page",
      ocrStatus: "skipped",
    });

    imageProcessor.queueContentHashes("plain-replacement");
    const plainResponse = await replaceImage(capture.id, imageForm());
    expect(plainResponse.status).toBe(200);
    expect(imageProcessor.lastMaximumDimension).toBeNull();
    const stored = captures.captures.get(capture.id)!;
    expect(stored).toMatchObject({
      mediaVersion: 4,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
      objectKey: expect.stringMatching(/\/display-v4-[0-9a-f-]+\.webp$/),
    });
  });

  test("rejects replacing an image with the content of another capture without changing either", async () => {
    const target = await seedImage({ status: "inbox", contentHash: "target-hash" });
    const existing = await seedImage({ status: "curated", contentHash: "existing-hash" });
    imageProcessor.queueContentHashes("existing-hash");
    await addThreadAndEncounter(target.id);
    const threadBefore = captures.threadItems.get(target.id)!.length;
    const storageBefore = storage.objects.size;
    const targetBefore = captures.captures.get(target.id)!;

    const response = await replaceImage(target.id, imageForm());
    expect(response.status).toBe(409);
    const body = await response.json() as { error: { code: string; details: Array<{ path: string; message: string }> } };
    expect(body.error.code).toBe("DUPLICATE_CAPTURE");
    expect(body.error.details).toContainEqual({ path: "captureId", message: existing.id });

    expect(captures.captures.get(target.id)).toEqual(targetBefore);
    expect(captures.captures.get(existing.id)?.contentHash).toBe("existing-hash");
    expect(captures.threadItems.get(target.id)).toHaveLength(threadBefore);
    expect(storage.objects.size).toBe(storageBefore);
    expect(storage.objects.has(targetBefore.objectKey!)).toBe(true);
  });

  test("returns duplicate true without touching the capture when replacing with its own image", async () => {
    const capture = await seedImage({ status: "curated", contentHash: "own-hash" });
    imageProcessor.queueContentHashes("own-hash");
    await addThreadAndEncounter(capture.id);
    const before = captures.captures.get(capture.id)!;
    const storageBefore = storage.objects.size;

    const response = await replaceImage(capture.id, imageForm());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      duplicate: true,
      capture: { id: capture.id, status: "curated" },
    });
    expect(captures.captures.get(capture.id)).toEqual(before);
    expect(captures.threadItems.get(capture.id)!.length).toBeGreaterThan(0);
    expect(storage.objects.size).toBe(storageBefore);
  });

  test("rejects malformed image replacement multipart bodies without mutating the capture", async () => {
    const capture = await seedImage();
    const before = captures.captures.get(capture.id)!;
    const missing = new FormData();
    missing.set("note", "not an image");
    const missingResponse = await replaceImage(capture.id, missing);
    expect(missingResponse.status).toBe(400);
    expect(await missingResponse.json()).toMatchObject({ error: { code: "IMAGE_REQUIRED" } });

    const partialPdf = imageForm();
    partialPdf.set("pdfPageNumber", "2");
    const pdfResponse = await replaceImage(capture.id, partialPdf);
    expect(pdfResponse.status).toBe(400);
    expect(await pdfResponse.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(captures.captures.get(capture.id)).toEqual(before);
    expect(storage.objects.has(before.objectKey!)).toBe(true);
  });

  test("keeps the capture unchanged when storing the replacement image fails", async () => {
    const capture = await seedImage();
    const before = captures.captures.get(capture.id)!;
    storage.failPutAt = 1;
    imageProcessor.queueContentHashes("failed-put-hash");
    const response = await replaceImage(capture.id, imageForm());
    expect(response.status).toBe(500);
    expect(captures.captures.get(capture.id)).toEqual(before);
    expect(storage.objects.has(before.objectKey!)).toBe(true);
  });

  test("clears text content, preserves metadata and encounters, and allows refilling it", async () => {
    const capture = await seedText({
      textContent: "Original text.",
      status: "inbox",
      contextText: "Context stays.",
      contextSource: "manual",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
    });
    const { threadItemId } = await addThreadAndEncounter(capture.id);
    const encounter = [...encounters.encounters.values()][0]!;
    expect(encounter.threadItemId).toBe(threadItemId);
    const before = captures.captures.get(capture.id)!;

    const response = await clearContent(capture.id);
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: CaptureJson };
    expect(body.capture).toMatchObject({
      id: capture.id,
      kind: "text",
      status: "in_progress",
      hasContent: false,
      textContent: null,
      contextText: "Context stays.",
      translation: "Terjemahan tetap.",
      personalNote: "Catatan tetap.",
      sourceType: "article",
      sourceTitle: "Source title",
      sourceUrl: "https://example.com/source",
      mimeType: null,
      imageUrl: null,
    });
    expect(body.capture.uploadedAt).toBe(before.uploadedAt.toISOString());
    expect(body.capture.threadItems).toEqual([]);
    expect(body.capture.encounters).toEqual([expect.objectContaining({ id: encounter.id, threadItemId: null })]);
    expect(captures.captures.get(capture.id)?.textContent).toBeNull();
    expect(storage.objects.size).toBe(0);

    expect((await app.request(`/api/v1/captures/${capture.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ textContent: "   " }),
    })).status).toBe(400);
    expect((await app.request(`/api/v1/captures/${capture.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ textContent: null }),
    })).status).toBe(400);

    const refill = await app.request(`/api/v1/captures/${capture.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ textContent: "Refilled text." }),
    });
    expect(refill.status).toBe(200);
    expect(await refill.json()).toMatchObject({
      capture: {
        id: capture.id,
        status: "in_progress",
        hasContent: true,
        textContent: "Refilled text.",
      },
    });
    const { capture: refilled } = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(refilled).toMatchObject({
      threadItems: [],
      encounters: [expect.objectContaining({ id: encounter.id, threadItemId: null })],
    });
  });

  test("moves an inbox text capture to in_progress when clearing its content", async () => {
    const capture = await seedText({ status: "inbox" });
    const response = await clearContent(capture.id);
    expect(response.status).toBe(200);
    expect((await response.json() as { capture: CaptureJson }).capture).toMatchObject({
      status: "in_progress",
      hasContent: false,
      textContent: null,
    });
  });

  test("removes Thread paragraphs when replacing text but keeps linked encounters", async () => {
    const capture = await seedText({ status: "in_progress", textContent: "First version." });
    const { threadItemId } = await addThreadAndEncounter(capture.id);
    const encounter = [...encounters.encounters.values()][0]!;
    expect(encounter.threadItemId).toBe(threadItemId);

    const response = await app.request(`/api/v1/captures/${capture.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ textContent: "Second version." }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      capture: {
        kind: "text",
        hasContent: true,
        textContent: "Second version.",
        status: "in_progress",
      },
    });
    const { capture: detail } = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(detail.threadItems).toEqual([]);
    expect(detail.encounters).toEqual([expect.objectContaining({ id: encounter.id, threadItemId: null })]);
    expect(captures.threadItems.get(capture.id) ?? []).toHaveLength(0);
  });

  test("rejects unsupported and merged captures with specific error codes", async () => {
    const momentId = crypto.randomUUID();
    await captures.create({
      id: momentId,
      kind: "moment",
      textContent: null,
      objectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      mediaVersion: 1,
      contentHash: null,
    });

    const textCapture = await seedText();
    for (const [captureId, form] of [[momentId, imageForm()], [textCapture.id, imageForm()]] as const) {
      const response = await replaceImage(captureId, form);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_CONTENT_UNSUPPORTED" } });
    }
    const momentClear = await clearContent(momentId);
    expect(momentClear.status).toBe(400);
    expect(await momentClear.json()).toMatchObject({ error: { code: "CAPTURE_CONTENT_UNSUPPORTED" } });

    const merged = await seedImage({ frameCount: 2 });
    captures.frames.set(merged.id, [
      {
        id: crypto.randomUUID(),
        isPrimary: true,
        sourceCaptureId: merged.id,
        objectKey: merged.objectKey,
        originalFilename: merged.originalFilename,
        mimeType: merged.mimeType,
        byteSize: merged.byteSize,
        width: merged.width,
        height: merged.height,
        mediaVersion: merged.mediaVersion,
        subtitleStartMs: null,
        subtitleEndMs: null,
        contextText: null,
        sourceUrl: null,
      },
      {
        id: crypto.randomUUID(),
        isPrimary: false,
        sourceCaptureId: crypto.randomUUID(),
        objectKey: "captures/2026/01/merged/other.webp",
        originalFilename: null,
        mimeType: "image/webp",
        byteSize: 10,
        width: 100,
        height: 100,
        mediaVersion: 1,
        subtitleStartMs: null,
        subtitleEndMs: null,
        contextText: null,
        sourceUrl: null,
      },
    ]);
    imageProcessor.queueContentHashes("merged-replacement");
    const mergeReplace = await replaceImage(merged.id, imageForm());
    expect(mergeReplace.status).toBe(409);
    expect(await mergeReplace.json()).toMatchObject({ error: { code: "CAPTURE_CONTENT_MERGED" } });
    const mergeClear = await clearContent(merged.id);
    expect(mergeClear.status).toBe(409);
    expect(await mergeClear.json()).toMatchObject({ error: { code: "CAPTURE_CONTENT_MERGED" } });
    expect(captures.captures.get(merged.id)?.objectKey).toBe(merged.objectKey);
  });

  test("returns capture-not-found for unknown captures on both content routes", async () => {
    const missingId = crypto.randomUUID();
    expect((await replaceImage(missingId, imageForm())).status).toBe(404);
    expect((await clearContent(missingId)).status).toBe(404);
  });
});

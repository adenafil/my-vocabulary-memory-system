import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const captureRepository = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const imageProcessor = new FakeImageProcessor();
const captureService = new CaptureService(captureRepository, storage, imageProcessor, 60);
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
spyOn(console, "error").mockImplementation(() => {});
let cookie = "";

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
  captureRepository.captures.clear();
  captureRepository.deletionJobs.length = 0;
  captureRepository.failOnCreate = false;
  imageProcessor.lastMaximumDimension = null;
  storage.reset();
});

async function uploadRequest(file: File, includeSession = true): Promise<Response> {
  const form = new FormData();
  form.set("image", file);
  return app.request("/api/v1/captures", {
    method: "POST",
    ...(includeSession ? { headers: { cookie } } : {}),
    body: form,
  });
}

async function uploadForm(form: FormData): Promise<Response> {
  return app.request("/api/v1/captures", { method: "POST", headers: { cookie }, body: form });
}

const pdfSpans = [
  { x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" },
  { x: 0.1, y: 0.17, width: 0.3, height: 0.05, text: "World" },
];

function pdfUploadForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set("image", new File([jpegSignature], "page-2.jpg", { type: "image/jpeg" }));
  form.set("pdfPageNumber", "2");
  form.set("pdfPageCount", "5");
  form.set("pdfDocumentName", "Annual Report");
  form.set("pdfPageText", "Hello\nWorld");
  form.set("pdfTextSpans", JSON.stringify(pdfSpans));
  for (const [key, value] of Object.entries(overrides)) {
    if (value === "") form.delete(key);
    else form.set(key, value);
  }
  return form;
}

const jpegSignature = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);

describe("POST /api/v1/captures", () => {
  test("requires an authenticated session", async () => {
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }), false);
    expect(response.status).toBe(401);
  });

  test("stores processed private images and creates an inbox capture", async () => {
    const response = await uploadRequest(new File([jpegSignature], "Movie Title.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(201);
    const body = await response.json() as {
      capture: Record<string, unknown> & { id: string; status: string; width: number; height: number };
    };
    expect(body.capture).toMatchObject({ status: "inbox", width: 1204, height: 540 });
    expect(body.capture.objectKey).toBeUndefined();
    expect(body.capture.originalFilename).toBeUndefined();
    expect(captureRepository.captures.get(body.capture.id)?.originalFilename).toBe("Movie Title.jpg");
    expect([...storage.objects.keys()]).toEqual([
      expect.stringMatching(/^captures\/\d{4}\/\d{2}\/[0-9a-f-]+\/display\.webp$/),
    ]);
    expect([...storage.objects.keys()].join(" ")).not.toContain("Movie Title");
  });

  test("returns the existing capture without storing duplicates", async () => {
    const first = await uploadRequest(new File([jpegSignature], "first.jpg", { type: "image/jpeg" }));
    expect(first.status).toBe(201);
    const firstBody = await first.json() as { capture: { id: string }; duplicate: boolean };
    expect(firstBody.duplicate).toBe(false);
    const objectsAfterFirst = storage.objects.size;

    const second = await uploadRequest(new File([jpegSignature], "second.jpg", { type: "image/jpeg" }));
    expect(second.status).toBe(200);
    const secondBody = await second.json() as { capture: { id: string }; duplicate: boolean };
    expect(secondBody.duplicate).toBe(true);
    expect(secondBody.capture.id).toBe(firstBody.capture.id);
    expect(captureRepository.captures.size).toBe(1);
    expect(storage.objects.size).toBe(objectsAfterFirst);
  });

  test("deduplicates simultaneous uploads of the same image", async () => {
    captureRepository.pauseContentHashLookups(2);
    const [first, second] = await Promise.all([
      uploadRequest(new File([jpegSignature], "first.jpg", { type: "image/jpeg" })),
      uploadRequest(new File([jpegSignature], "second.jpg", { type: "image/jpeg" })),
    ]);
    const firstBody = await first.json() as { capture: { id: string }; duplicate: boolean };
    const secondBody = await second.json() as { capture: { id: string }; duplicate: boolean };

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect([firstBody.duplicate, secondBody.duplicate].sort()).toEqual([false, true]);
    expect(firstBody.capture.id).toBe(secondBody.capture.id);
    expect(captureRepository.captures.size).toBe(1);
    expect(storage.objects.size).toBe(1);
  });

  test("queues failed concurrent-duplicate cleanup for retry", async () => {
    captureRepository.pauseContentHashLookups(2);
    storage.failDeleteAt = 1;

    const responses = await Promise.all([
      uploadRequest(new File([jpegSignature], "first.jpg", { type: "image/jpeg" })),
      uploadRequest(new File([jpegSignature], "second.jpg", { type: "image/jpeg" })),
    ]);

    expect(responses.map(response => response.status).sort()).toEqual([200, 201]);
    expect(captureRepository.deletionJobs).toHaveLength(1);
    expect(await storage.exists(captureRepository.deletionJobs[0]!)).toBe(true);
  });

  test("rejects malformed upload batch metadata", async () => {
    const form = new FormData();
    form.set("image", new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    form.set("batchPosition", "1.5");

    const response = await uploadForm(form);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  test("rejects unsupported declared file types before processing", async () => {
    const response = await uploadRequest(new File(["text"], "capture.txt", { type: "text/plain" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "UNSUPPORTED_IMAGE_TYPE" } });
  });

  test("rejects a declared JPEG whose bytes have no JPEG signature", async () => {
    const response = await uploadRequest(
      new File(["not a jpeg"], "capture.jpg", { type: "image/jpeg" }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_IMAGE_SIGNATURE" } });
  });

  test("returns 500 without storing an object when the display upload fails", async () => {
    storage.failPutAt = 1;
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(500);
    expect(storage.objects.size).toBe(0);
    expect(captureRepository.captures.size).toBe(0);
  });

  test("removes the stored display object when the database insert fails", async () => {
    captureRepository.failOnCreate = true;
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(500);
    expect(storage.objects.size).toBe(0);
  });

  test("stores PDF page metadata, renders at the PDF bound, and skips automatic OCR", async () => {
    const response = await uploadForm(pdfUploadForm());
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: { id: string } };
    expect(imageProcessor.lastMaximumDimension).toBe(2_000);

    const stored = captureRepository.captures.get(body.capture.id);
    expect(stored).toMatchObject({
      kind: "image",
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: pdfSpans,
      ocrStatus: "skipped",
    });

    const detail = await app.request(`/api/v1/captures/${body.capture.id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const detailBody = await detail.json() as { capture: Record<string, unknown> };
    expect(detailBody.capture).toMatchObject({
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: pdfSpans,
    });
  });

  test("stores identical blank PDF pages on different pages as distinct captures", async () => {
    const first = await uploadForm(pdfUploadForm());
    expect(first.status).toBe(201);
    const firstBody = await first.json() as { capture: { id: string }; duplicate: boolean };
    expect(firstBody.duplicate).toBe(false);

    const second = await uploadForm(pdfUploadForm({ pdfPageNumber: "3" }));
    expect(second.status).toBe(201);
    const secondBody = await second.json() as { capture: { id: string }; duplicate: boolean };
    expect(secondBody.duplicate).toBe(false);
    expect(secondBody.capture.id).not.toBe(firstBody.capture.id);

    expect(captureRepository.captures.size).toBe(2);
    expect(storage.objects.size).toBe(2);
    const hashes = [...captureRepository.captures.values()].map(capture => capture.contentHash);
    expect(new Set(hashes).size).toBe(2);
    expect(hashes).not.toContain("fixture-content-hash");
  });

  test("still deduplicates the same PDF page", async () => {
    const first = await uploadForm(pdfUploadForm());
    expect(first.status).toBe(201);
    const firstBody = await first.json() as { capture: { id: string }; duplicate: boolean };
    expect(firstBody.duplicate).toBe(false);

    const second = await uploadForm(pdfUploadForm());
    expect(second.status).toBe(200);
    const secondBody = await second.json() as { capture: { id: string }; duplicate: boolean };
    expect(secondBody.duplicate).toBe(true);
    expect(secondBody.capture.id).toBe(firstBody.capture.id);
    expect(captureRepository.captures.size).toBe(1);
    expect(storage.objects.size).toBe(1);
  });

  test("deduplicates legacy PDF pages that still store the raw image hash", async () => {
    const legacy = await captureRepository.create({
      id: crypto.randomUUID(),
      kind: "image",
      textContent: null,
      objectKey: "captures/2026/12/legacy/display.webp",
      originalFilename: "page-2.jpg",
      mimeType: "image/webp",
      byteSize: 20,
      width: 100,
      height: 100,
      mediaVersion: 1,
      contentHash: "fixture-content-hash",
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: pdfSpans,
    });

    const response = await uploadForm(pdfUploadForm());
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: { id: string }; duplicate: boolean };
    expect(body.duplicate).toBe(true);
    expect(body.capture.id).toBe(legacy.id);
    expect(captureRepository.captures.size).toBe(1);
    expect(storage.objects.size).toBe(0);
  });

  test("accepts a scanned PDF page with empty text and no spans", async () => {
    const form = pdfUploadForm();
    form.set("pdfPageText", "");
    form.set("pdfTextSpans", "[]");
    const response = await uploadForm(form);
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: { id: string } };
    expect(captureRepository.captures.get(body.capture.id)).toMatchObject({ pdfPageText: "", pdfTextSpans: [] });
  });

  test("strips NUL characters that PostgreSQL cannot store from PDF text", async () => {
    const form = pdfUploadForm({
      pdfDocumentName: "Annual\u0000 Report",
      pdfPageText: "Hello\u0000\nWorld",
    });
    form.set("pdfTextSpans", JSON.stringify([{ ...pdfSpans[0], text: "Hel\u0000lo" }]));
    const response = await uploadForm(form);
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: { id: string } };
    expect(captureRepository.captures.get(body.capture.id)).toMatchObject({
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello\nWorld",
      pdfTextSpans: [{ ...pdfSpans[0], text: "Hello" }],
    });
  });

  test("leaves PDF fields null and the screenshot bound in place for ordinary uploads", async () => {
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: { id: string } };
    expect(imageProcessor.lastMaximumDimension).toBeNull();
    expect(captureRepository.captures.get(body.capture.id)).toMatchObject({
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      ocrStatus: "pending",
    });
    const detail = await app.request(`/api/v1/captures/${body.capture.id}`, { headers: { cookie } });
    const detailBody = await detail.json() as { capture: Record<string, unknown> };
    expect(detailBody.capture).toMatchObject({
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
    });
  });

  test("rejects partial PDF metadata", async () => {
    const response = await uploadForm(pdfUploadForm({ pdfTextSpans: "" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(captureRepository.captures.size).toBe(0);
  });

  test("rejects a PDF page number beyond the page count", async () => {
    const response = await uploadForm(pdfUploadForm({ pdfPageNumber: "6" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  test("rejects malformed and out-of-page PDF text spans", async () => {
    const malformed = await uploadForm(pdfUploadForm({ pdfTextSpans: "not json" }));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });

    const outside = await uploadForm(pdfUploadForm({
      pdfTextSpans: JSON.stringify([{ x: 0.9, y: 0.1, width: 0.2, height: 0.05, text: "Hello" }]),
    }));
    expect(outside.status).toBe(400);
    expect(await outside.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(captureRepository.captures.size).toBe(0);
  });
});

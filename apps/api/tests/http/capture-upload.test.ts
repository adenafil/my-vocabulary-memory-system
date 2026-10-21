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
const captureService = new CaptureService(captureRepository, storage, new FakeImageProcessor(), 60);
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
    passwordHash: await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4_096,
      timeCost: 1,
    }),
  });
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }),
  });
  cookie = response.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captureRepository.captures.clear();
  captureRepository.deletionJobs.length = 0;
  captureRepository.failOnCreate = false;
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
    expect(body.capture.thumbnailObjectKey).toBeUndefined();
    expect(body.capture.originalFilename).toBeUndefined();
    expect(captureRepository.captures.get(body.capture.id)?.originalFilename).toBe("Movie Title.jpg");
    expect([...storage.objects.keys()]).toEqual([
      expect.stringMatching(/^captures\/\d{4}\/\d{2}\/[0-9a-f-]+\/display\.webp$/),
      expect.stringMatching(/^captures\/\d{4}\/\d{2}\/[0-9a-f-]+\/thumbnail\.webp$/),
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
    expect(storage.objects.size).toBe(2);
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

  test("removes the display object when thumbnail upload fails", async () => {
    storage.failPutAt = 2;
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(500);
    expect(storage.objects.size).toBe(0);
    expect(captureRepository.captures.size).toBe(0);
  });

  test("removes both stored objects when the database insert fails", async () => {
    captureRepository.failOnCreate = true;
    const response = await uploadRequest(new File([jpegSignature], "capture.jpg", { type: "image/jpeg" }));
    expect(response.status).toBe(500);
    expect(storage.objects.size).toBe(0);
  });
});

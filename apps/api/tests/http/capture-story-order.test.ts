import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureRecord } from "../../src/modules/captures/capture.repository";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

const authRepository = new FakeAuthRepository();
const captureRepository = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const captureService = new CaptureService(captureRepository, storage, new FakeImageProcessor(), 60);
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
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
  captureRepository.batches.clear();
  storage.reset();
});

function addStoryCapture(overrides: Partial<CaptureRecord> & { batchCreatedAt?: Date | null; batchPosition?: number | null; uploadBatchId?: string | null }): CaptureRecord {
  const id = overrides.id ?? crypto.randomUUID();
  const { batchCreatedAt, batchPosition, uploadBatchId, ...rest } = overrides;
  const capture: CaptureRecord = {
    id,
    kind: "image",
    textContent: null,
    status: "inbox",
    objectKey: `captures/2026/09/${id}/display.webp`,
    thumbnailObjectKey: `captures/2026/09/${id}/thumbnail.webp`,
    originalFilename: "example.jpeg",
    mimeType: "image/webp",
    byteSize: 10_000,
    thumbnailByteSize: null,
    width: 1204,
    height: 540,
    mediaVersion: 1,
    contentHash: `hash-${id}`,
    uploadedAt: new Date("2026-09-19T00:00:00Z"),
    updatedAt: new Date("2026-09-19T00:00:00Z"),
    ...rest,
  };
  captureRepository.captures.set(id, {
    ...capture,
    contextText: null,
    contextSource: null,
    ocrStatus: "pending",
    ocrText: null,
    ocrConfidence: null,
    ocrWeakWords: null,
    ocrAttemptedAt: null,
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    encounteredAt: null,
    curatedAt: null,
    captureSessionId: capture.captureSessionId ?? null,
    sessionName: null,
    uploadBatchId: uploadBatchId ?? capture.uploadBatchId ?? null,
    batchCreatedAt: batchCreatedAt ?? null,
    batchPosition: batchPosition ?? null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  });
  storage.objects.set(capture.objectKey!, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  storage.objects.set(capture.thumbnailObjectKey!, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  return capture;
}

async function walkDefaultIds(limit: number): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (;;) {
    const response = await app.request(
      `/api/v1/captures?status=inbox&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    ids.push(...body.captures.map(capture => capture.id));
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return ids;
}

describe("inbox story order", () => {
  test("keeps batch positions in story order with the newest set first", async () => {
    const batchAt = new Date("2026-01-01T00:00:00Z");
    // Uploaded times are scrambled on purpose: story order must come from
    // batch position, not from who finished uploading first.
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000b002", uploadedAt: new Date("2026-01-01T00:00:03Z"), batchCreatedAt: batchAt, batchPosition: 2 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000b000", uploadedAt: new Date("2026-01-01T00:00:01Z"), batchCreatedAt: batchAt, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000b001", uploadedAt: new Date("2026-01-01T00:00:02Z"), batchCreatedAt: batchAt, batchPosition: 1 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000s999", uploadedAt: new Date("2026-02-01T00:00:00Z") });

    const response = await app.request("/api/v1/captures?status=inbox&limit=10", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(body.captures.map(capture => capture.id)).toEqual([
      "00000000-0000-4000-8000-00000000s999",
      "00000000-0000-4000-8000-00000000b000",
      "00000000-0000-4000-8000-00000000b001",
      "00000000-0000-4000-8000-00000000b002",
    ]);
    expect(body.nextCursor).toBeNull();
  });

  test("paginates story order without repeats or gaps", async () => {
    const firstAt = new Date("2026-01-01T00:00:00Z");
    const secondAt = new Date("2026-03-01T00:00:00Z");
    const firstBatchId = "00000000-0000-4000-8000-00000000aa01";
    const secondBatchId = "00000000-0000-4000-8000-00000000aa02";
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const id = `00000000-0000-4000-8000-00000000110${index}`;
      ids.push(id);
      addStoryCapture({ id, uploadedAt: new Date(firstAt.getTime() + index * 1_000), uploadBatchId: firstBatchId, batchCreatedAt: firstAt, batchPosition: index });
    }
    for (let index = 0; index < 3; index += 1) {
      const id = `00000000-0000-4000-8000-00000000120${index}`;
      ids.push(id);
      addStoryCapture({ id, uploadedAt: new Date(secondAt.getTime() + index * 1_000), uploadBatchId: secondBatchId, batchCreatedAt: secondAt, batchPosition: index });
    }

    const firstWalk = await walkDefaultIds(2);
    expect(firstWalk).toHaveLength(6);
    expect(new Set(firstWalk).size).toBe(6);
    // Newest set first, positions ascending inside each set.
    expect(firstWalk).toEqual([
      "00000000-0000-4000-8000-000000001200",
      "00000000-0000-4000-8000-000000001201",
      "00000000-0000-4000-8000-000000001202",
      "00000000-0000-4000-8000-000000001100",
      "00000000-0000-4000-8000-000000001101",
      "00000000-0000-4000-8000-000000001102",
    ]);
    expect(await walkDefaultIds(2)).toEqual(firstWalk);
  });

  test("keeps same-millisecond batches separate instead of interleaving", async () => {
    const batchAt = new Date("2026-04-01T00:00:00Z");
    const batchA = "00000000-0000-4000-8000-00000000ab01";
    const batchB = "00000000-0000-4000-8000-00000000ab02";
    // Completion order is scrambled; the batch id must keep each story whole.
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000d010", uploadedAt: new Date("2026-04-01T00:00:05Z"), uploadBatchId: batchA, batchCreatedAt: batchAt, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000d100", uploadedAt: new Date("2026-04-01T00:00:01Z"), uploadBatchId: batchB, batchCreatedAt: batchAt, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000d011", uploadedAt: new Date("2026-04-01T00:00:04Z"), uploadBatchId: batchA, batchCreatedAt: batchAt, batchPosition: 1 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000d101", uploadedAt: new Date("2026-04-01T00:00:02Z"), uploadBatchId: batchB, batchCreatedAt: batchAt, batchPosition: 1 });

    const walked = await walkDefaultIds(1);
    expect(walked).toEqual([
      "00000000-0000-4000-8000-00000000d010",
      "00000000-0000-4000-8000-00000000d011",
      "00000000-0000-4000-8000-00000000d100",
      "00000000-0000-4000-8000-00000000d101",
    ]);
  });

  test("paginates detached captures without repeating a row", async () => {
    const at = new Date("2026-05-01T00:00:00Z");
    // A detached session deletes the batch row but keeps each capture's
    // position. The cursor must still carry that position, or the cursor row
    // compares greater than the -1 default and repeats forever.
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000e200", uploadedAt: at, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000e201", uploadedAt: at, batchPosition: 1 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000e202", uploadedAt: at, batchPosition: 2 });

    const first = await app.request("/api/v1/captures?status=inbox&limit=2", { headers: { cookie } });
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(firstBody.captures.map(capture => capture.id)).toEqual([
      "00000000-0000-4000-8000-00000000e200",
      "00000000-0000-4000-8000-00000000e201",
    ]);
    expect(firstBody.nextCursor).toBeTruthy();

    const second = await app.request(`/api/v1/captures?status=inbox&limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(200);
    const secondBody = await second.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(secondBody.captures.map(capture => capture.id)).toEqual(["00000000-0000-4000-8000-00000000e202"]);
    expect(secondBody.nextCursor).toBeNull();
  });

  test("leaves oldest and newest sorts on upload time", async () => {
    const batchAt = new Date("2026-01-01T00:00:00Z");
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000c002", uploadedAt: new Date("2026-01-05T00:00:00Z"), batchCreatedAt: batchAt, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000c001", uploadedAt: new Date("2026-01-02T00:00:00Z"), batchCreatedAt: batchAt, batchPosition: 1 });

    const oldest = await app.request("/api/v1/captures?status=inbox&limit=10&sort=oldest", { headers: { cookie } });
    const oldestBody = await oldest.json() as { captures: Array<{ id: string }> };
    expect(oldestBody.captures.map(capture => capture.id)).toEqual([
      "00000000-0000-4000-8000-00000000c001",
      "00000000-0000-4000-8000-00000000c002",
    ]);

    const newest = await app.request("/api/v1/captures?status=inbox&limit=10&sort=newest", { headers: { cookie } });
    const newestBody = await newest.json() as { captures: Array<{ id: string }> };
    expect(newestBody.captures.map(capture => capture.id)).toEqual([
      "00000000-0000-4000-8000-00000000c002",
      "00000000-0000-4000-8000-00000000c001",
    ]);
  });

  test("rejects pre-story-order Inbox cursors that could skip a batch", async () => {
    const batchAt = new Date("2026-06-01T00:00:00Z");
    const batchId = "00000000-0000-4000-8000-00000000ff01";
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000f000", uploadedAt: new Date("2026-06-01T00:00:01Z"), uploadBatchId: batchId, batchCreatedAt: batchAt, batchPosition: 0 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000f001", uploadedAt: new Date("2026-06-01T00:00:02Z"), uploadBatchId: batchId, batchCreatedAt: batchAt, batchPosition: 1 });
    addStoryCapture({ id: "00000000-0000-4000-8000-00000000f002", uploadedAt: new Date("2026-06-01T00:00:03Z"), uploadBatchId: batchId, batchCreatedAt: batchAt, batchPosition: 2 });

    // Pre-deployment Inbox cursors carried neither batch field, even when the
    // cursor row belonged to a batch. Reusing one with the new grouping would
    // read it as a loose capture and skip the rest of its batch.
    const legacyCursor = Buffer.from(JSON.stringify({
      uploadedAt: new Date("2026-06-01T00:00:01Z").toISOString(),
      id: "00000000-0000-4000-8000-00000000f000",
    })).toString("base64url");
    const rejected = await app.request(`/api/v1/captures?status=inbox&limit=2&cursor=${encodeURIComponent(legacyCursor)}`, { headers: { cookie } });
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "CAPTURE_LIST_CHANGED" } });

    // A current versioned cursor for the same row paginates without skipping.
    const first = await app.request("/api/v1/captures?status=inbox&limit=1", { headers: { cookie } });
    const firstBody = await first.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(firstBody.nextCursor).toBeTruthy();
    const second = await app.request(`/api/v1/captures?status=inbox&limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(200);
  });
});

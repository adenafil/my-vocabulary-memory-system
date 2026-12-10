import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { ApiKeyService } from "../../src/modules/auth/api-key.service";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { ObjectStorage } from "../../src/infrastructure/storage/object-storage";
import type { VideoInbox } from "../../src/modules/video-imports/video-file-inbox";
import type { RenderVideoFrameOptions, RenderedVideoFrame } from "../../src/modules/video-imports/video-frame-renderer";
import { VideoImportService } from "../../src/modules/video-imports/video-import.service";
import { FakeApiKeyRepository } from "../helpers/fake-api-key-repository";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeVideoImportRepository } from "../helpers/fake-video-import-repository";
import { testConfig } from "../helpers/test-config";

const PASSWORD = "correct horse battery staple";
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

const sampleSrt = `1
00:00:01,000 --> 00:00:03,500
I'm Marie.

2
00:00:04,000 --> 00:00:06,000
Hello &amp; welcome.
`;

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, 3600);
const keyRepository = new FakeApiKeyRepository();
const apiKeyService = new ApiKeyService(keyRepository);
const imports = new FakeVideoImportRepository();
const stored = new Map<string, { bytes: Uint8Array; contentType: string }>();
const rendered: RenderVideoFrameOptions[] = [];

const storage = {
  put: async (objectKey: string, bytes: Uint8Array, metadata: { contentType: string }) => {
    stored.set(objectKey, { bytes, contentType: metadata.contentType });
  },
  get: async (objectKey: string) => {
    const item = stored.get(objectKey);
    if (!item) throw new Error("Object not found.");
    return { bytes: item.bytes, contentType: item.contentType, contentLength: item.bytes.byteLength };
  },
  exists: async (objectKey: string) => stored.has(objectKey),
  delete: async (objectKey: string) => {
    stored.delete(objectKey);
  },
  createTemporaryReadUrl: async () => "",
} as ObjectStorage;

const renderFrame = async (
  bytes: Uint8Array,
  options: RenderVideoFrameOptions = {},
): Promise<RenderedVideoFrame> => {
  rendered.push(options);
  return { bytes, mimeType: "image/webp", width: 1_280, height: 720 };
};

const videoImportService = new VideoImportService({
  repository: imports,
  sessions: { findById: async () => null },
  inbox: {
    list: async () => [],
    resolve: async () => {
      throw new Error("No inbox in this test.");
    },
    delete: async () => {},
  } as unknown as VideoInbox,
  captures: { deleteMany: async () => ({ deletedCount: 0 }) },
  storage,
  renderFrame,
});

const app = createApp({
  config: testConfig,
  authService,
  apiKeyService,
  videoImportService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});

let ownerToken = "";
let otherToken = "";

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: OWNER_ID,
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash(PASSWORD, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  authRepository.users.set("other", {
    id: OTHER_ID,
    username: "other",
    email: "other@wordkeep.test",
    passwordHash: await Bun.password.hash(PASSWORD, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  keyRepository.usernames.set(OWNER_ID, "owner");
  keyRepository.usernames.set(OTHER_ID, "other");

  ownerToken = await createKey("owner@wordkeep.test", "OwnerTermux");
  otherToken = await createKey("other@wordkeep.test", "OtherTermux");
});

beforeEach(() => {
  imports.imports.clear();
  imports.cues.clear();
  imports.captures.clear();
  imports.captureIds.clear();
  stored.clear();
  rendered.length = 0;
});

describe("remote video imports", () => {
  test("creates an import idempotently, rejects an active duplicate, and hides it from other users", async () => {
    const clientRequestId = crypto.randomUUID();
    const first = await createRemote({ clientRequestId });
    expect(first.status).toBe(201);
    const created = (await first.json() as { import: RemoteImport }).import;
    expect(created).toMatchObject({
      status: "queued",
      sourceKind: "device_remote",
      deviceName: "Pixel 7",
      subtitleSource: "upload",
      totalCues: 2,
      processedCues: 0,
      userId: OWNER_ID,
    });

    const repeated = await createRemote({ clientRequestId });
    expect(repeated.status).toBe(201);
    expect((await repeated.json() as { import: RemoteImport }).import.id).toBe(created.id);
    expect(imports.imports.size).toBe(1);

    const conflict = await createRemote({ filename: "film.mkv", deviceName: "Pixel 7" });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });

    // Two phones may hold a file with the same basename.
    const tablet = await createRemote({ filename: "film.mkv", deviceName: "Tablet" });
    expect(tablet.status).toBe(201);

    // The active-import index is owner-scoped, so a second account may use the
    // same device label and filename without colliding with this import.
    const otherSameDevice = await createRemote(
      { filename: "film.mkv", deviceName: "Pixel 7" },
      otherToken,
    );
    expect(otherSameDevice.status).toBe(201);

    const otherRead = await app.request(`/api/v1/remote/video-imports/${created.id}`, {
      headers: { "x-api-key": otherToken },
    });
    expect(otherRead.status).toBe(404);

    const otherStart = await app.request(`/api/v1/remote/video-imports/${created.id}/start`, {
      method: "POST",
      headers: { "x-api-key": otherToken },
    });
    expect(otherStart.status).toBe(404);
  });

  test("stores the subtitle track chosen on the phone", async () => {
    const created = await createImport({ subtitleTrackIndex: "3", subtitleLanguage: "eng" });
    expect(created).toMatchObject({
      subtitleSource: "embedded",
      subtitleTrackIndex: 3,
      subtitleLanguage: "eng",
    });
  });

  test("streams cues, burns subtitles server-side, and completes as frames arrive", async () => {
    const created = await createImport();
    const started = await post(`/api/v1/remote/video-imports/${created.id}/start`);
    expect(started.status).toBe(200);
    expect((await started.json() as { import: RemoteImport }).import.status).toBe("processing");

    const cuesResponse = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues?status=pending`,
      { headers: { "x-api-key": ownerToken } },
    );
    expect(cuesResponse.status).toBe(200);
    const page = await cuesResponse.json() as {
      cues: Array<{ id: string; position: number; startMs: number; endMs: number; sampleTimeMs: number; text: string; status: string }>;
      nextPosition: number | null;
    };
    expect(page.nextPosition).toBeNull();
    expect(page.cues).toHaveLength(2);
    expect(page.cues[0]).toMatchObject({
      position: 0,
      startMs: 1_000,
      endMs: 3_500,
      sampleTimeMs: 2_000,
      text: "I'm Marie.",
      status: "pending",
    });
    expect(page.cues[1]?.sampleTimeMs).toBe(4_800);

    const firstUpload = await uploadFrame(created.id, page.cues[0]!.id);
    expect(firstUpload.status).toBe(200);
    const firstBody = await firstUpload.json() as { status: string; import: RemoteImport };
    expect(firstBody.status).toBe("recorded");
    expect(firstBody.import.processedCues).toBe(1);
    expect(firstBody.import.status).toBe("processing");
    expect(stored.size).toBe(1);
    const objectKey = [...stored.keys()][0] ?? "";
    expect(objectKey).toMatch(new RegExp(`^captures/\\d{4}/\\d{2}/${page.cues[0]!.id}/display\\.webp$`));
    expect(stored.get(objectKey)?.contentType).toBe("image/webp");
    expect(rendered.at(-1)?.subtitleText).toBe("I'm Marie.");

    const duplicate = await uploadFrame(created.id, page.cues[0]!.id);
    expect(duplicate.status).toBe(200);
    const duplicateBody = await duplicate.json() as { status: string; import: RemoteImport };
    expect(duplicateBody.status).toBe("duplicate");
    expect(duplicateBody.import.processedCues).toBe(1);
    expect(stored.size).toBe(1);

    const secondUpload = await uploadFrame(created.id, page.cues[1]!.id);
    expect(secondUpload.status).toBe(200);
    const secondBody = await secondUpload.json() as { status: string; import: RemoteImport };
    expect(secondBody.status).toBe("recorded");
    expect(secondBody.import).toMatchObject({
      status: "completed",
      processedCues: 2,
      totalCues: 2,
    });

    // A lost response for the frame that completed the import must retry as a
    // duplicate, not fail because the import is no longer processing.
    const lastFrameRetry = await uploadFrame(created.id, page.cues[1]!.id);
    expect(lastFrameRetry.status).toBe(200);
    expect((await lastFrameRetry.json() as { status: string }).status).toBe("duplicate");
    expect(stored.size).toBe(2);

    const complete = await post(`/api/v1/remote/video-imports/${created.id}/complete`);
    expect(complete.status).toBe(200);
    expect((await complete.json() as { import: RemoteImport }).import.status).toBe("completed");

    const retry = await post(`/api/v1/remote/video-imports/${created.id}/retry`);
    expect(retry.status).toBe(409);
    expect(await retry.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NO_FAILED_CUES" } });
  });

  test("records a failed cue, retries it, and finishes the import", async () => {
    const created = await createImport({ filename: "broken.mkv" });
    await post(`/api/v1/remote/video-imports/${created.id}/start`);
    const cues = await listCues(created.id);

    const failure = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues/${cues[0]!.id}/fail`,
      {
        method: "POST",
        headers: { "x-api-key": ownerToken, "content-type": "application/json" },
        body: JSON.stringify({ message: "ffmpeg could not seek" }),
      },
    );
    expect(failure.status).toBe(200);
    expect((await failure.json() as { import: RemoteImport }).import).toMatchObject({
      status: "processing",
      processedCues: 1,
      failedCues: 1,
    });

    await uploadFrame(created.id, cues[1]!.id);
    const failedImport = await getImport(created.id);
    expect(failedImport).toMatchObject({ status: "completed", failedCues: 1 });

    const retried = await post(`/api/v1/remote/video-imports/${created.id}/retry`);
    expect(retried.status).toBe(200);
    expect((await retried.json() as { import: RemoteImport }).import).toMatchObject({
      status: "queued",
      failedCues: 0,
      processedCues: 1,
    });

    await post(`/api/v1/remote/video-imports/${created.id}/start`);
    const pending = await listCues(created.id);
    expect(pending.map((cue) => cue.position)).toEqual([0]);
    await uploadFrame(created.id, pending[0]!.id);

    expect(await getImport(created.id)).toMatchObject({
      status: "completed",
      processedCues: 2,
      failedCues: 0,
    });
  });

  test("cancels an active import and refuses later frames", async () => {
    const created = await createImport({ filename: "cancel.mkv" });
    await post(`/api/v1/remote/video-imports/${created.id}/start`);
    const cues = await listCues(created.id);

    const canceled = await post(`/api/v1/remote/video-imports/${created.id}/cancel`, {
      removeFrames: true,
    });
    expect(canceled.status).toBe(200);
    expect((await canceled.json() as { import: RemoteImport }).import.status).toBe("canceled");

    const again = await post(`/api/v1/remote/video-imports/${created.id}/cancel`);
    expect(again.status).toBe(200);
    expect((await again.json() as { import: RemoteImport }).import.status).toBe("canceled");

    const late = await uploadFrame(created.id, cues[0]!.id);
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NOT_ACTIVE" } });
    expect(stored.size).toBe(0);
  });

  test("honours burnSubtitle=false and validates frames", async () => {
    const created = await createImport({ filename: "plain.mkv", burnSubtitle: "false" });
    await post(`/api/v1/remote/video-imports/${created.id}/start`);
    const cues = await listCues(created.id);

    await uploadFrame(created.id, cues[0]!.id);
    expect(rendered.at(-1)?.subtitleText).toBeNull();

    const wrongType = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues/${cues[1]!.id}/frame`,
      {
        method: "POST",
        headers: { "x-api-key": ownerToken, "content-type": "image/png" },
        body: new Blob([webpBytes()]),
      },
    );
    expect(wrongType.status).toBe(400);
    expect(await wrongType.json()).toMatchObject({ error: { code: "VIDEO_FRAME_TYPE_UNSUPPORTED" } });

    const notWebp = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues/${cues[1]!.id}/frame`,
      {
        method: "POST",
        headers: { "x-api-key": ownerToken, "content-type": "image/webp" },
        body: new Blob([Uint8Array.from([1, 2, 3])]),
      },
    );
    expect(notWebp.status).toBe(400);
    expect(await notWebp.json()).toMatchObject({ error: { code: "VIDEO_FRAME_TYPE_UNSUPPORTED" } });

    const empty = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues/${cues[1]!.id}/frame`,
      {
        method: "POST",
        headers: { "x-api-key": ownerToken, "content-type": "image/webp" },
        body: new Blob([new ArrayBuffer(0)]),
      },
    );
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ error: { code: "VIDEO_FRAME_EMPTY" } });

    const unknownCue = await uploadFrame(created.id, crypto.randomUUID());
    expect(unknownCue.status).toBe(404);
    expect(await unknownCue.json()).toMatchObject({ error: { code: "VIDEO_CUE_NOT_FOUND" } });

    const badFailure = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues/${cues[1]!.id}/fail`,
      {
        method: "POST",
        headers: { "x-api-key": ownerToken, "content-type": "application/json" },
        body: JSON.stringify({ message: "" }),
      },
    );
    expect(badFailure.status).toBe(400);
  });

  test("requires a subtitle file on create", async () => {
    const data = new FormData();
    data.set("clientRequestId", crypto.randomUUID());
    data.set("filename", "film.mkv");
    data.set("sourceSizeBytes", "1000");
    data.set("deviceName", "Pixel 7");
    const response = await app.request("/api/v1/remote/video-imports", {
      method: "POST",
      headers: { "x-api-key": ownerToken },
      body: data,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "SUBTITLE_FILE_REQUIRED" } });
  });

  test("accepts a browser session for the same remote flow", async () => {
    const login = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@wordkeep.test", password: PASSWORD }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie") ?? "";
    expect(cookie).not.toBe("");

    const data = new FormData();
    data.set("clientRequestId", crypto.randomUUID());
    data.set("filename", "phone.mkv");
    data.set("sourceSizeBytes", "2000000");
    data.set("deviceName", "Android PWA");
    data.set("srt", new File([sampleSrt], "phone.srt", { type: "application/x-subrip" }));

    const createdResponse = await app.request("/api/v1/remote/video-imports", {
      method: "POST",
      headers: { cookie },
      body: data,
    });
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json() as { import: RemoteImport }).import;

    const started = await app.request(`/api/v1/remote/video-imports/${created.id}/start`, {
      method: "POST",
      headers: { cookie },
    });
    expect(started.status).toBe(200);

    const cuesResponse = await app.request(
      `/api/v1/remote/video-imports/${created.id}/cues?status=pending`,
      { headers: { cookie } },
    );
    expect(cuesResponse.status).toBe(200);
    const cues = (await cuesResponse.json() as { cues: Array<{ id: string }> }).cues;
    expect(cues).toHaveLength(2);

    for (const cue of cues) {
      const uploaded = await app.request(
        `/api/v1/remote/video-imports/${created.id}/cues/${cue.id}/frame`,
        {
          method: "POST",
          headers: { cookie, "content-type": "image/webp" },
          body: new Blob([webpBytes()]),
        },
      );
      expect(uploaded.status).toBe(200);
    }

    const completed = await app.request(`/api/v1/remote/video-imports/${created.id}/complete`, {
      method: "POST",
      headers: { cookie },
    });
    expect(completed.status).toBe(200);
    expect((await completed.json() as { import: RemoteImport }).import).toMatchObject({
      status: "completed",
      processedCues: 2,
    });
  });

  test("rejects unauthenticated remote calls", async () => {
    const response = await app.request("/api/v1/remote/video-imports");
    expect(response.status).toBe(401);
  });
});

type RemoteImport = {
  id: string;
  status: string;
  sourceKind: string;
  deviceName: string | null;
  subtitleSource: string;
  subtitleTrackIndex: number | null;
  subtitleLanguage: string | null;
  totalCues: number;
  processedCues: number;
  failedCues: number;
  userId: string | null;
};

async function createKey(email: string, name: string): Promise<string> {
  const login = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie") ?? "";
  const response = await app.request("/api/v1/api-keys", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { token: string }).token;
}

async function createRemote(
  overrides: Record<string, string> = {},
  token = ownerToken,
): Promise<Response> {
  const data = new FormData();
  data.set("clientRequestId", overrides.clientRequestId ?? crypto.randomUUID());
  data.set("filename", overrides.filename ?? "film.mkv");
  data.set("sourceSizeBytes", overrides.sourceSizeBytes ?? "1000000");
  data.set("deviceName", overrides.deviceName ?? "Pixel 7");
  if (overrides.sourceTitle) data.set("sourceTitle", overrides.sourceTitle);
  if (overrides.captureSessionId) data.set("captureSessionId", overrides.captureSessionId);
  if (overrides.offsetMs) data.set("offsetMs", overrides.offsetMs);
  if (overrides.burnSubtitle) data.set("burnSubtitle", overrides.burnSubtitle);
  if (overrides.subtitleTrackIndex) data.set("subtitleTrackIndex", overrides.subtitleTrackIndex);
  if (overrides.subtitleLanguage) data.set("subtitleLanguage", overrides.subtitleLanguage);
  data.set("srt", new File([overrides.srt ?? sampleSrt], "film.srt", { type: "application/x-subrip" }));

  return await app.request("/api/v1/remote/video-imports", {
    method: "POST",
    headers: { "x-api-key": token },
    body: data,
  });
}

async function createImport(overrides: Record<string, string> = {}): Promise<RemoteImport> {
  const response = await createRemote(overrides);
  expect(response.status).toBe(201);
  return (await response.json() as { import: RemoteImport }).import;
}

async function getImport(id: string): Promise<RemoteImport> {
  const response = await app.request(`/api/v1/remote/video-imports/${id}`, {
    headers: { "x-api-key": ownerToken },
  });
  expect(response.status).toBe(200);
  return (await response.json() as { import: RemoteImport }).import;
}

async function listCues(id: string): Promise<Array<{ id: string; position: number }>> {
  const response = await app.request(`/api/v1/remote/video-imports/${id}/cues?status=pending`, {
    headers: { "x-api-key": ownerToken },
  });
  expect(response.status).toBe(200);
  return (await response.json() as { cues: Array<{ id: string; position: number }> }).cues;
}

async function uploadFrame(importId: string, cueId: string): Promise<Response> {
  return await app.request(`/api/v1/remote/video-imports/${importId}/cues/${cueId}/frame`, {
    method: "POST",
    headers: { "x-api-key": ownerToken, "content-type": "image/webp" },
    body: new Blob([webpBytes()]),
  });
}

async function post(path: string, body?: unknown): Promise<Response> {
  return await app.request(path, {
    method: "POST",
    headers: {
      "x-api-key": ownerToken,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function webpBytes(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x04, 0x00, 0x00, 0x00, // chunk size
    0x57, 0x45, 0x42, 0x50, // WEBP
  ]);
}

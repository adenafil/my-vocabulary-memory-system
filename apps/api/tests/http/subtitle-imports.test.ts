import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { SubtitleImportService } from "../../src/modules/subtitle-imports/subtitle-import.service";
import { MAX_SUBTITLE_FILE_BYTES, MAX_SUBTITLE_CUES } from "../../src/modules/subtitle-imports/subtitle-parser";
import { MAX_SUBTITLE_UPLOAD_BYTES } from "../../src/modules/subtitle-imports/subtitle-import.routes";
import { SubtitleImportWorker } from "../../src/modules/subtitle-imports/subtitle-import.worker";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeSubtitleImportRepository } from "../helpers/fake-subtitle-import-repository";
import { testConfig } from "../helpers/test-config";

const sessionId = "11111111-1111-4111-8111-111111111111";

const sessionsStub = {
  findById: async (id: string): Promise<CaptureSessionRecord | null> => id === sessionId
    ? {
        id: sessionId,
        name: "The Beautiful Person",
        sourceType: "film",
        sourceTitle: null,
        sourceDetail: null,
        sourceUrl: null,
        encounteredAt: null,
        pinnedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    : null,
} as unknown as CaptureSessionRepository;

const authRepository = new FakeAuthRepository();
const imports = new FakeSubtitleImportRepository();
const authService = new AuthService(authRepository, 3600);
const subtitleImportService = new SubtitleImportService(imports, sessionsStub);
const app = createApp({
  config: testConfig,
  authService,
  subtitleImportService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
let cookie = "";

const sampleSrt = `1
00:00:01,000 --> 00:00:03,500
I'm Marie.
Sister of that pretentious cretin.

2
00:00:04,000 --> 00:00:06,000
<i>Hello</i> &amp; welcome.
`;

function srtWithCues(count: number) {
  return Array.from({ length: count }, (_, index) => `${index + 1}\n00:00:01,000 --> 00:00:02,000\nCue ${index + 1}`).join("\n\n");
}

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  const login = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }),
  });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  imports.imports.clear();
});

function subtitleForm(content: string | Uint8Array, options?: { filename?: string; sessionId?: string | null }) {
  const form = new FormData();
  const source = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const bytes = new ArrayBuffer(source.byteLength);
  new Uint8Array(bytes).set(source);
  form.set("file", new File([bytes], options?.filename ?? "film.srt", { type: "application/x-subrip" }));
  if (options?.sessionId) form.set("captureSessionId", options.sessionId);
  return form;
}

function upload(content: string | Uint8Array, options?: { filename?: string; sessionId?: string | null; authenticated?: boolean }) {
  return app.request("/api/v1/subtitle-imports", {
    method: "POST",
    headers: options?.authenticated === false ? {} : { cookie },
    body: subtitleForm(content, options),
  });
}

type ImportBody = { import: { id: string; status: string; totalCues: number; importedCues: number; originalFilename: string; captureSessionId: string | null; sessionName: string | null } };

describe("subtitle import API", () => {
  test("requires authentication for upload, list, read, and cancel", async () => {
    const uploadResponse = await upload(sampleSrt, { authenticated: false });
    expect(uploadResponse.status).toBe(401);
    expect((await app.request("/api/v1/subtitle-imports")).status).toBe(401);
    expect((await app.request(`/api/v1/subtitle-imports/${crypto.randomUUID()}`)).status).toBe(401);
    expect((await app.request(`/api/v1/subtitle-imports/${crypto.randomUUID()}/cancel`, { method: "POST" })).status).toBe(401);
    expect(imports.imports.size).toBe(0);
  });

  test("uploads an SRT as a queued import without a Session", async () => {
    const response = await upload(sampleSrt);
    expect(response.status).toBe(201);
    const body = await response.json() as ImportBody;
    expect(body.import).toMatchObject({
      status: "queued",
      totalCues: 2,
      importedCues: 0,
      originalFilename: "film.srt",
      captureSessionId: null,
      sessionName: null,
    });
    const cues = imports.cues(body.import.id);
    expect(cues.map((cue) => cue.text)).toEqual(["I'm Marie.\nSister of that pretentious cretin.", "Hello & welcome."]);
    expect(cues.map((cue) => [cue.position, cue.startMs, cue.endMs])).toEqual([[0, 1_000, 3_500], [1, 4_000, 6_000]]);
  });

  test("accepts an optional Session and stores its id", async () => {
    const response = await upload(sampleSrt, { sessionId });
    expect(response.status).toBe(201);
    const body = await response.json() as ImportBody;
    expect(body.import.captureSessionId).toBe(sessionId);
  });

  test("rejects a malformed Session id and an unknown Session", async () => {
    const malformed = await upload(sampleSrt, { sessionId: "not-a-uuid" });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "VALIDATION_ERROR", details: [{ path: "captureSessionId" }] } });
    expect(imports.imports.size).toBe(0);

    const unknown = await upload(sampleSrt, { sessionId: crypto.randomUUID() });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "CAPTURE_SESSION_NOT_FOUND" } });
    expect(imports.imports.size).toBe(0);
  });

  test("rejects missing, empty, invalid, and oversized files", async () => {
    const missing = await app.request("/api/v1/subtitle-imports", { method: "POST", headers: { cookie }, body: new FormData() });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: { code: "SUBTITLE_FILE_REQUIRED" } });

    const empty = await upload(new Uint8Array());
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ error: { code: "EMPTY_SUBTITLE_FILE" } });

    const invalidEncoding = await upload(new Uint8Array([0xff, 0xfe, 0x00]));
    expect(invalidEncoding.status).toBe(400);
    expect(await invalidEncoding.json()).toMatchObject({ error: { code: "INVALID_SUBTITLE_ENCODING" } });

    const noCues = await upload("this is not a subtitle file\n\nneither is this");
    expect(noCues.status).toBe(400);
    expect(await noCues.json()).toMatchObject({ error: { code: "SUBTITLE_NO_CUES" } });

    const tooManyCues = await upload(srtWithCues(MAX_SUBTITLE_CUES + 1));
    expect(tooManyCues.status).toBe(400);
    expect(await tooManyCues.json()).toMatchObject({ error: { code: "SUBTITLE_TOO_MANY_CUES" } });

    const oversized = await upload(new Uint8Array(MAX_SUBTITLE_FILE_BYTES + 1));
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ error: { code: "SUBTITLE_FILE_TOO_LARGE" } });
    expect(imports.imports.size).toBe(0);
  });

  test("rejects an oversized request body before parsing the upload", async () => {
    const serviceSpy = spyOn(subtitleImportService, "upload");
    const response = await upload(new Uint8Array(MAX_SUBTITLE_UPLOAD_BYTES + 1));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "SUBTITLE_FILE_TOO_LARGE" } });
    expect(serviceSpy).not.toHaveBeenCalled();
    expect(imports.imports.size).toBe(0);
    serviceSpy.mockRestore();
  });

  test("lists only active imports and filters by Session", async () => {
    const first = await (await upload(sampleSrt)).json() as ImportBody;
    const second = await (await upload(sampleSrt, { sessionId })).json() as ImportBody;

    const all = await app.request("/api/v1/subtitle-imports", { headers: { cookie } });
    expect(all.status).toBe(200);
    expect((await all.json() as { imports: ImportBody["import"][] }).imports.map((item) => item.id)).toEqual([first.import.id, second.import.id]);

    const filtered = await app.request(`/api/v1/subtitle-imports?captureSessionId=${sessionId}`, { headers: { cookie } });
    expect(filtered.status).toBe(200);
    expect((await filtered.json() as { imports: ImportBody["import"][] }).imports.map((item) => item.id)).toEqual([second.import.id]);

    expect((await app.request("/api/v1/subtitle-imports?captureSessionId=nope", { headers: { cookie } })).status).toBe(400);
  });

  test("reports progress as the worker imports cues", async () => {
    const created = await (await upload(sampleSrt)).json() as ImportBody;
    expect((await app.request(`/api/v1/subtitle-imports/${created.import.id}`, { headers: { cookie } })).status).toBe(200);

    await new SubtitleImportWorker(imports, { limit: 1, paceMs: 0, sleep: async () => {} }).run();

    const progress = await app.request(`/api/v1/subtitle-imports/${created.import.id}`, { headers: { cookie } });
    expect(progress.status).toBe(200);
    expect(await progress.json()).toMatchObject({ import: { status: "processing", importedCues: 1, totalCues: 2 } });

    await new SubtitleImportWorker(imports, { limit: 10, paceMs: 0, sleep: async () => {} }).run();
    expect(await (await app.request(`/api/v1/subtitle-imports/${created.import.id}`, { headers: { cookie } })).json()).toMatchObject({ import: { status: "completed", importedCues: 2 } });
    expect((await app.request("/api/v1/subtitle-imports", { headers: { cookie } })).json()).resolves.toMatchObject({ imports: [] });
  });

  test("cancels a queued import and leaves finished imports untouched", async () => {
    const created = await (await upload(sampleSrt)).json() as ImportBody;
    const canceled = await app.request(`/api/v1/subtitle-imports/${created.import.id}/cancel`, { method: "POST", headers: { cookie } });
    expect(canceled.status).toBe(200);
    expect(await canceled.json()).toMatchObject({ import: { status: "canceled" } });
    expect((await app.request("/api/v1/subtitle-imports", { headers: { cookie } })).json()).resolves.toMatchObject({ imports: [] });

    const finished = await (await upload(sampleSrt)).json() as ImportBody;
    await new SubtitleImportWorker(imports, { limit: 10, paceMs: 0, sleep: async () => {} }).run();
    const repeated = await app.request(`/api/v1/subtitle-imports/${finished.import.id}/cancel`, { method: "POST", headers: { cookie } });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ import: { status: "completed" } });
  });

  test("returns 404 for unknown imports and invalid ids", async () => {
    const unknownId = crypto.randomUUID();
    expect((await app.request(`/api/v1/subtitle-imports/${unknownId}`, { headers: { cookie } })).status).toBe(404);
    expect((await app.request(`/api/v1/subtitle-imports/${unknownId}/cancel`, { method: "POST", headers: { cookie } })).status).toBe(404);
    const invalid = await app.request("/api/v1/subtitle-imports/not-a-uuid", { headers: { cookie } });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });
});

import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import type { VideoInbox } from "../../src/modules/video-imports/video-file-inbox";
import { VideoInboxError } from "../../src/modules/video-imports/video-file-inbox";
import type { VideoProbe } from "../../src/modules/video-imports/video-frame-extractor";
import { VideoImportService } from "../../src/modules/video-imports/video-import.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeVideoImportRepository } from "../helpers/fake-video-import-repository";
import { testConfig } from "../helpers/test-config";

const sessionId = "11111111-1111-4111-8111-111111111111";
const activeSessionId = "22222222-2222-4222-8222-222222222222";

const sessionsStub = {
  findById: async (id: string): Promise<CaptureSessionRecord | null> => [sessionId, activeSessionId].includes(id)
    ? {
        id,
        name: "La Boum",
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

const probe: VideoProbe = {
  durationMs: 6_628_000,
  width: 1_196,
  height: 720,
  videoCodec: "h264",
  pixFmt: "yuv420p",
  colorTransfer: "bt709",
  colorPrimaries: "bt709",
  isHdr: false,
  hasAudio: true,
  subtitleTracks: [
    { index: 2, codec: "subrip", language: "eng", title: "English", textBased: true, forced: false, default: true },
    { index: 3, codec: "hdmv_pgs_subtitle", language: "ind", title: null, textBased: false, forced: false, default: false },
  ],
};

const sampleSrt = `1
00:00:01,000 --> 00:00:03,500
I'm Marie.

2
00:00:04,000 --> 00:00:06,000
<i>Hello</i> &amp; welcome.
`;

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, 3600);
const imports = new FakeVideoImportRepository();
const deletedFrames: string[] = [];
let currentProbe = probe;
let missingFiles = new Set<string>();

const inbox = {
  list: async () => [
    { filename: "film.mkv", sizeBytes: 1_000, modifiedAt: new Date("2026-10-31T18:00:00Z") },
    { filename: "idle.mp4", sizeBytes: 2_000, modifiedAt: new Date("2026-10-30T18:00:00Z") },
  ],
  resolve: async (filename: string) => {
    if (missingFiles.has(filename) || !["film.mkv", "idle.mp4"].includes(filename)) {
      throw new VideoInboxError("VIDEO_NOT_FOUND", "The video file no longer exists in the inbox.");
    }
    return { filename, path: `/srv/video-inbox/${filename}`, sizeBytes: 1_000 };
  },
  delete: async () => {},
} as unknown as VideoInbox;

const videoImportService = new VideoImportService({
  repository: imports,
  sessions: sessionsStub,
  inbox,
  captures: {
    deleteMany: async (ids: string[]) => {
      deletedFrames.push(...ids);
      return { deletedCount: ids.length };
    },
  },
  probe: async () => currentProbe,
});

const app = createApp({
  config: testConfig,
  authService,
  videoImportService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
let cookie = "";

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
  imports.cues.clear();
  imports.captureIds.clear();
  deletedFrames.length = 0;
  currentProbe = probe;
  missingFiles = new Set();
});

function form(fields: Record<string, string>, srt?: string) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  if (srt !== undefined) body.set("srt", new File([srt], "film.srt", { type: "application/x-subrip" }));
  return body;
}

function createImport(fields: Record<string, string> = {}, srt?: string) {
  return app.request("/api/v1/video-imports", {
    method: "POST",
    headers: { cookie },
    body: form({
      filename: "film.mkv",
      subtitleSource: "embedded",
      ...fields,
    }, srt),
  });
}

type ImportBody = {
  import: {
    id: string;
    status: string;
    sourceFilename: string;
    totalCues: number;
    failedCues: number;
    subtitleTrackIndex: number | null;
    subtitleSource: string;
    captureSessionId: string | null;
    burnSubtitle: boolean;
    offsetMs: number;
  };
};

describe("video import API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/video-files")).status).toBe(401);
    expect((await app.request("/api/v1/video-files/tracks?filename=film.mkv")).status).toBe(401);
    expect((await app.request("/api/v1/video-imports")).status).toBe(401);
    expect((await app.request(`/api/v1/video-imports/${crypto.randomUUID()}`)).status).toBe(401);
    expect((await app.request(`/api/v1/video-imports/${crypto.randomUUID()}/cancel`, { method: "POST" })).status).toBe(401);
    expect((await app.request(`/api/v1/video-imports/${crypto.randomUUID()}/retry`, { method: "POST" })).status).toBe(401);
    expect((await app.request(`/api/v1/video-imports/${crypto.randomUUID()}/run`, { method: "POST" })).status).toBe(401);
  });

  test("lists inbox videos with inUse and no absolute paths", async () => {
    imports.seed({ sourceFilename: "film.mkv", status: "processing" });
    const response = await app.request("/api/v1/video-files", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { files: Array<{ filename: string; sizeBytes: number; inUse: boolean }> };
    expect(body.files.map((file) => file.filename).sort()).toEqual(["film.mkv", "idle.mp4"]);
    expect(body.files.find((file) => file.filename === "film.mkv")?.inUse).toBeTrue();
    expect(body.files.find((file) => file.filename === "idle.mp4")?.inUse).toBeFalse();
    expect(JSON.stringify(body)).not.toContain("/srv/");
  });

  test("inspects a video and exposes text and image subtitle tracks", async () => {
    const response = await app.request("/api/v1/video-files/tracks?filename=film.mkv", { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      video: {
        filename: "film.mkv",
        ...probe,
      },
    });

    expect((await app.request("/api/v1/video-files/tracks?filename=..%2Ffilm.mkv", { headers: { cookie } })).status).toBe(404);
    expect((await app.request("/api/v1/video-files/tracks", { headers: { cookie } })).status).toBe(400);
  });

  test("creates an embedded import, selects the English track, and blocks a duplicate", async () => {
    const response = await createImport({ captureSessionId: sessionId, sourceTitle: "La Boum", burnSubtitle: "false" });
    expect(response.status).toBe(201);
    const body = await response.json() as ImportBody;
    expect(body.import).toMatchObject({
      status: "queued",
      sourceFilename: "film.mkv",
      subtitleSource: "embedded",
      subtitleTrackIndex: 2,
      captureSessionId: sessionId,
      totalCues: 0,
      burnSubtitle: false,
    });

    const duplicate = await createImport();
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });
  });

  test("skips forced tracks when auto-selecting and rejects forced-only files", async () => {
    currentProbe = {
      ...probe,
      subtitleTracks: [
        { index: 2, codec: "subrip", language: "eng", title: "English (Forced)", textBased: true, forced: true, default: true },
        { index: 3, codec: "subrip", language: "eng", title: "English", textBased: true, forced: false, default: false },
      ],
    };
    const response = await createImport();
    expect(response.status).toBe(201);
    const body = await response.json() as ImportBody;
    expect(body.import.subtitleTrackIndex).toBe(3);

    currentProbe = {
      ...probe,
      subtitleTracks: [
        { index: 2, codec: "subrip", language: "eng", title: "English (Forced)", textBased: true, forced: true, default: true },
      ],
    };
    const forcedOnly = await createImport({ filename: "idle.mp4" });
    expect(forcedOnly.status).toBe(400);
    expect(await forcedOnly.json()).toMatchObject({ error: { code: "SUBTITLE_TRACK_FORCED_ONLY" } });
  });

  test("rejects HDR, oversized, missing, and image-based tracks", async () => {
    currentProbe = { ...probe, isHdr: true };
    const hdr = await createImport();
    expect(hdr.status).toBe(400);
    expect(await hdr.json()).toMatchObject({ error: { code: "VIDEO_HDR_UNSUPPORTED" } });

    currentProbe = { ...probe, width: 3_840, height: 2_160 };
    const large = await createImport();
    expect(large.status).toBe(400);
    expect(await large.json()).toMatchObject({ error: { code: "VIDEO_RESOLUTION_UNSUPPORTED" } });

    currentProbe = probe;
    const imageTrack = await createImport({ trackIndex: "3" });
    expect(imageTrack.status).toBe(400);
    expect(await imageTrack.json()).toMatchObject({ error: { code: "SUBTITLE_TRACK_NOT_TEXT" } });

    missingFiles.add("film.mkv");
    const missing = await createImport();
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "VIDEO_NOT_FOUND" } });
  });

  test("creates an upload import with parsed, normalized, and offset cues", async () => {
    const response = await createImport({ subtitleSource: "upload", offsetMs: "250", burnSubtitle: "true" }, sampleSrt);
    expect(response.status).toBe(201);
    const body = await response.json() as ImportBody;
    expect(body.import).toMatchObject({
      status: "queued",
      subtitleSource: "upload",
      totalCues: 2,
      offsetMs: 250,
      subtitleTrackIndex: null,
    });
    expect(imports.cues.get(body.import.id)?.map(({ id, position, startMs, endMs, text }) => ({
      id,
      position,
      startMs,
      endMs,
      text,
    }))).toEqual([
      { id: expect.any(String), position: 0, startMs: 1_250, endMs: 3_750, text: "I'm Marie." },
      { id: expect.any(String), position: 1, startMs: 4_250, endMs: 6_250, text: "Hello & welcome." },
    ]);

    const missing = await createImport({ subtitleSource: "upload" });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: { code: "SUBTITLE_FILE_REQUIRED" } });

    const invalid = await createImport({ filename: "idle.mp4", subtitleSource: "upload" }, "not a subtitle file");
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "SUBTITLE_NO_CUES" } });

    const badSession = await createImport({ filename: "idle.mp4", captureSessionId: "not-a-uuid" });
    expect(badSession.status).toBe(400);
    const unknownSession = await createImport({ filename: "idle.mp4", captureSessionId: crypto.randomUUID() });
    expect(unknownSession.status).toBe(404);
  });

  test("lists active and recent imports and filters by Session", async () => {
    const first = imports.seed({ sourceFilename: "first.mkv", status: "processing", createdAt: new Date("2026-10-01T00:00:00Z") });
    const second = imports.seed({ sourceFilename: "second.mkv", status: "completed", captureSessionId: sessionId });

    const all = await app.request("/api/v1/video-imports", { headers: { cookie } });
    expect(all.status).toBe(200);
    expect((await all.json() as { imports: ImportBody["import"][] }).imports.map((item) => item.id)).toEqual([first.id, second.id]);

    const filtered = await app.request(`/api/v1/video-imports?captureSessionId=${sessionId}`, { headers: { cookie } });
    expect((await filtered.json() as { imports: ImportBody["import"][] }).imports.map((item) => item.id)).toEqual([second.id]);

    expect((await app.request("/api/v1/video-imports?captureSessionId=nope", { headers: { cookie } })).status).toBe(400);
    expect((await app.request(`/api/v1/video-imports/${first.id}`, { headers: { cookie } })).status).toBe(200);
    expect((await app.request(`/api/v1/video-imports/${crypto.randomUUID()}`, { headers: { cookie } })).status).toBe(404);
  });

  test("cancels an active import and optionally removes its frames", async () => {
    const record = imports.seed({ status: "processing" });
    imports.captureIds.set(record.id, ["frame-1", "frame-2"]);

    const response = await app.request(`/api/v1/video-imports/${record.id}/cancel`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ removeFrames: true }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ import: { status: "canceled" } });
    expect(deletedFrames).toEqual(["frame-1", "frame-2"]);

    const completed = imports.seed({ status: "completed" });
    const rejected = await app.request(`/api/v1/video-imports/${completed.id}/cancel`, {
      method: "POST",
      headers: { cookie },
    });
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NOT_ACTIVE" } });
  });

  test("requests an immediate run for a queued import", async () => {
    const record = imports.seed({ status: "queued" });
    const response = await app.request(`/api/v1/video-imports/${record.id}/run`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      import: { id: record.id, status: "queued", runRequestedAt: expect.any(String) },
    });

    const completed = imports.seed({ status: "completed" });
    const rejected = await app.request(`/api/v1/video-imports/${completed.id}/run`, {
      method: "POST",
      headers: { cookie },
    });
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NOT_ACTIVE" } });

    const missing = imports.seed({ status: "queued", sourceFilename: "gone.mkv" });
    const missingSource = await app.request(`/api/v1/video-imports/${missing.id}/run`, {
      method: "POST",
      headers: { cookie },
    });
    expect(missingSource.status).toBe(409);
    expect(await missingSource.json()).toMatchObject({ error: { code: "VIDEO_SOURCE_MISSING" } });

    const unknown = await app.request(`/api/v1/video-imports/${crypto.randomUUID()}/run`, {
      method: "POST",
      headers: { cookie },
    });
    expect(unknown.status).toBe(404);
  });

  test("retries failed cues only while the source is still in the inbox", async () => {
    const record = imports.seed({ status: "completed", failedCues: 2, totalCues: 5 });
    const response = await app.request(`/api/v1/video-imports/${record.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      import: { status: "processing", failedCues: 0, runRequestedAt: expect.any(String) },
    });

    const clean = imports.seed({ status: "completed", failedCues: 0 });
    const noFailures = await app.request(`/api/v1/video-imports/${clean.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(noFailures.status).toBe(409);
    expect(await noFailures.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NO_FAILED_CUES" } });

    const missing = imports.seed({ status: "failed", failedCues: 1, sourceFilename: "gone.mkv" });
    const missingSource = await app.request(`/api/v1/video-imports/${missing.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(missingSource.status).toBe(409);
    expect(await missingSource.json()).toMatchObject({ error: { code: "VIDEO_SOURCE_MISSING" } });

    const active = imports.seed({ status: "failed", failedCues: 1, sourceFilename: "busy.mkv" });
    imports.seed({ status: "processing", sourceFilename: "busy.mkv" });
    const conflict = await app.request(`/api/v1/video-imports/${active.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });
  });
});

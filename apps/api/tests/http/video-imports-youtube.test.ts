import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { rm, stat } from "node:fs/promises";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type {
  CaptureSessionInput,
  CaptureSessionRecord,
  CaptureSessionRepository,
} from "../../src/modules/capture-sessions/capture-session.repository";
import type { VideoInbox } from "../../src/modules/video-imports/video-file-inbox";
import { VideoImportService } from "../../src/modules/video-imports/video-import.service";
import {
  MAX_YOUTUBE_COOKIE_BYTES,
  YouTubeCookieStore,
  type YouTubeCookieStatus,
} from "../../src/modules/video-imports/youtube-cookie-store";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { pickEnglishCaptionTrack } from "../../src/modules/video-imports/youtube-captions";
import {
  YouTubeError,
  type YouTubeInspection,
  type YouTubeLookup,
  type YouTubeSource,
} from "../../src/modules/video-imports/youtube-client";
import { parseYouTubeUrl } from "../../src/modules/video-imports/youtube-url";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeVideoImportRepository } from "../helpers/fake-video-import-repository";
import { testConfig } from "../helpers/test-config";

const VIDEO_ID = "fNvBsfb3TzU";
const sessionId = "11111111-1111-4111-8111-111111111111";
const cookiePath = `/tmp/wordkeep-test-youtube-cookies-${crypto.randomUUID()}.txt`;
const YOUTUBE_JAR = [
  "# Netscape HTTP Cookie File",
  ".youtube.com\tTRUE\t/\tTRUE\t1809182977\tSID\tabc123",
  "#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1809182977\tHSID\tdef456",
  "",
].join("\n");

const manualTrack = {
  language: "en",
  name: "English",
  origin: "manual" as const,
  formats: ["srt", "vtt"],
};
const autoTrack = {
  language: "en",
  name: "English (auto-generated)",
  origin: "auto" as const,
  formats: ["vtt"],
};

const lookup: YouTubeLookup = {
  video: {
    videoId: VIDEO_ID,
    url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    title: "A French film",
    channel: "A channel",
    durationMs: 754_500,
    publishedAt: "2024-01-02T00:00:00.000Z",
    isLive: false,
    playableInEmbed: true,
  },
  tracks: [manualTrack, autoTrack],
  maxHeight: 720,
};

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, 3600);
const imports = new FakeVideoImportRepository();
const sessions = new Map<string, CaptureSessionRecord>();
const youtubeCalls: Array<{ action: string; value: unknown }> = [];
let currentTracks = [manualTrack, autoTrack];
let inspectFailure: YouTubeError | null = null;
let lookupMaxHeight = 720;
let lookupPlayableInEmbed = true;

const sessionsStub = {
  findById: async (id: string) => sessions.get(id) ?? null,
  create: async (input: CaptureSessionInput & { id: string }) => {
    const record: CaptureSessionRecord = {
      ...input,
      pinnedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    sessions.set(record.id, record);
    return record;
  },
  delete: async (id: string) => {
    sessions.delete(id);
    return [];
  },
} as unknown as CaptureSessionRepository;

const inbox = {
  list: async () => [],
  resolve: async () => {
    throw new Error("YouTube tests must not resolve server inbox files.");
  },
  delete: async () => {},
} as unknown as VideoInbox;

const youtube: YouTubeSource = {
  async lookup(url: string) {
    youtubeCalls.push({ action: "lookup", value: url });
    const parsed = parseYouTubeUrl(url);
    return {
      ...lookup,
      maxHeight: lookupMaxHeight,
      tracks: currentTracks,
      video: {
        ...lookup.video,
        videoId: parsed.videoId,
        url: parsed.canonicalUrl,
        playableInEmbed: lookupPlayableInEmbed,
      },
    };
  },
  async inspect(url: string, preferred) {
    youtubeCalls.push({ action: "inspect", value: preferred ?? null });
    const result = await youtube.lookup(url);
    if (inspectFailure) throw inspectFailure;
    const selected = pickEnglishCaptionTrack(result.tracks, preferred);
    if (!selected) {
      throw new YouTubeError("YOUTUBE_SUBTITLES_UNAVAILABLE", "This video has no English captions.");
    }
    const inspection: YouTubeInspection = {
      ...result,
      selectedTrack: selected,
      cueCount: 2,
      sampleCues: [
        { position: 0, startMs: 2_000, endMs: 3_000, text: "Bonjour tout le monde" },
        { position: 1, startMs: 3_000, endMs: 4_000, text: "tout le monde" },
      ],
      soundCueCount: 1,
      duplicateCueCount: 0,
    };
    return inspection;
  },
  async prepare() {
    throw new Error("not used by HTTP tests");
  },
  async resolveVideo() {
    throw new Error("not used by HTTP tests");
  },
  async downloadVideo() {
    throw new Error("not used by HTTP tests");
  },
  async delete(importId: string) {
    youtubeCalls.push({ action: "delete", value: importId });
  },
};

const videoImportService = new VideoImportService({
  repository: imports,
  sessions: sessionsStub,
  inbox,
  captures: {
    deleteMany: async (ids: string[]) => ({ deletedCount: ids.length }),
  },
  youtube,
  youtubeCookies: new YouTubeCookieStore(cookiePath),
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
    passwordHash: await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4096,
      timeCost: 1,
    }),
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
  sessions.clear();
  youtubeCalls.length = 0;
  currentTracks = [manualTrack, autoTrack];
  inspectFailure = null;
  lookupMaxHeight = 720;
  lookupPlayableInEmbed = true;
});

function createYouTube(body: Record<string, unknown>) {
  return app.request("/api/v1/video-imports/youtube", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

type YouTubeImportBody = {
  import: {
    id: string;
    status: string;
    sourceKind: string;
    sourceFilename: string;
    sourceSizeBytes: number;
    sourceTitle: string | null;
    sourceUrl: string | null;
    sourceVideoId: string | null;
    sourceChannel: string | null;
    sourceDurationMs: number | null;
    playableInEmbed: boolean | null;
    videoHeight: number | null;
    subtitleSource: string;
    subtitleTrackIndex: number | null;
    subtitleLanguage: string | null;
    subtitleOrigin: string | null;
    subtitleTranslated: boolean;
    captureSessionId: string | null;
    failedCues: number;
    totalCues: number;
    runRequestedAt: string | null;
    sourceDeletedAt: string | null;
  };
};

describe("YouTube import API", () => {
  test("requires authentication", async () => {
    const url = `/api/v1/video-files/youtube?url=${encodeURIComponent(`https://youtu.be/${VIDEO_ID}`)}`;
    expect((await app.request(url)).status).toBe(401);
    expect((await app.request("/api/v1/video-imports/youtube", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: `https://youtu.be/${VIDEO_ID}` }),
    })).status).toBe(401);
  });

  test("inspects a YouTube URL and returns track choices and cleaned cue samples", async () => {
    const response = await app.request(
      `/api/v1/video-files/youtube?url=${encodeURIComponent(`https://youtu.be/${VIDEO_ID}?si=x`)}&origin=auto&language=en`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(200);
    const body = await response.json() as { youtube: YouTubeInspection };
    expect(body.youtube.video).toMatchObject({
      videoId: VIDEO_ID,
      url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      title: "A French film",
      channel: "A channel",
      durationMs: 754_500,
      playableInEmbed: true,
    });
    expect(body.youtube.tracks.map((track) => track.origin)).toEqual(["manual", "auto"]);
    expect(body.youtube.selectedTrack).toMatchObject({ origin: "auto" });
    expect(body.youtube.maxHeight).toBe(720);
    expect(body.youtube.cueCount).toBe(2);
    expect(body.youtube.sampleCues.map((cue) => cue.text)).toEqual([
      "Bonjour tout le monde",
      "tout le monde",
    ]);
    expect(youtubeCalls).toContainEqual({
      action: "inspect",
      value: { language: "en", origin: "auto" },
    });
  });

  test("returns 429 when YouTube rate-limits a caption download", async () => {
    inspectFailure = new YouTubeError(
      "YOUTUBE_RATE_LIMITED",
      "YouTube is rate-limiting requests from this server. Wait a few minutes and try again.",
    );
    const response = await app.request(
      `/api/v1/video-files/youtube?url=${encodeURIComponent(`https://youtu.be/${VIDEO_ID}`)}`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: "YOUTUBE_RATE_LIMITED" } });
  });

  test("rejects malformed, playlist, and live URLs with 400-level errors", async () => {
    const cases: Array<[string, string]> = [
      ["not a url", "YOUTUBE_URL_INVALID"],
      [`https://www.youtube.com/watch?v=${VIDEO_ID}&list=PL123`, "YOUTUBE_PLAYLIST_UNSUPPORTED"],
      ["https://www.youtube.com/live/abcdefghijk", "YOUTUBE_LIVE_URL_UNSUPPORTED"],
    ];

    for (const [url, code] of cases) {
      const response = await app.request(
        `/api/v1/video-files/youtube?url=${encodeURIComponent(url)}`,
        { headers: { cookie } },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code } });
    }

    expect((await app.request("/api/v1/video-files/youtube", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/video-files/youtube?url=", { headers: { cookie } })).status).toBe(400);
  });

  test("creates a queued YouTube import with manual captions and provenance", async () => {
    sessions.set(sessionId, {
      id: sessionId,
      name: "Existing session",
      sourceType: "film",
      sourceTitle: null,
      sourceDetail: null,
      sourceUrl: null,
      encounteredAt: null,
      pinnedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await createYouTube({
      url: `https://youtu.be/${VIDEO_ID}`,
      captureSessionId: sessionId,
    });

    expect(response.status).toBe(201);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import).toMatchObject({
      status: "queued",
      sourceKind: "youtube_url",
      sourceFilename: `${VIDEO_ID}.mp4`,
      sourceSizeBytes: 0,
      sourceTitle: "A French film",
      sourceUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      sourceVideoId: VIDEO_ID,
      sourceChannel: "A channel",
      sourceDurationMs: 754_500,
      playableInEmbed: true,
      videoHeight: 480,
      subtitleSource: "youtube",
      subtitleTrackIndex: null,
      subtitleLanguage: "en",
      subtitleOrigin: "manual",
      subtitleTranslated: false,
      captureSessionId: sessionId,
      totalCues: 0,
    });
    // Work is only queued; the API must not download the video.
    expect(youtubeCalls.map((call) => call.action)).toEqual(["lookup"]);
  });

  test("stores the selected 720p quality", async () => {
    const response = await createYouTube({
      url: `https://youtu.be/${VIDEO_ID}`,
      videoHeight: 720,
    });

    expect(response.status).toBe(201);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import.videoHeight).toBe(720);
  });

  test("stores an embedding block on the queued import", async () => {
    lookupPlayableInEmbed = false;
    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}` });

    expect(response.status).toBe(201);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import.playableInEmbed).toBeFalse();
  });

  test("rejects a quality the server does not allow", async () => {
    lookupMaxHeight = 480;
    const response = await createYouTube({
      url: `https://youtu.be/${VIDEO_ID}`,
      videoHeight: 720,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "YOUTUBE_HEIGHT_UNSUPPORTED" } });
    expect(imports.imports.size).toBe(0);
  });

  test("rejects a quality outside the two offered choices", async () => {
    const response = await createYouTube({
      url: `https://youtu.be/${VIDEO_ID}`,
      videoHeight: 1080,
    });

    expect(response.status).toBe(400);
    expect(imports.imports.size).toBe(0);
  });

  test("falls back to auto captions only when that is all the video has", async () => {
    currentTracks = [autoTrack];
    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}` });

    expect(response.status).toBe(201);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import).toMatchObject({
      subtitleOrigin: "auto",
      subtitleLanguage: "en",
      subtitleTranslated: false,
    });
  });

  test("rejects a video without English captions", async () => {
    currentTracks = [];
    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}` });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "YOUTUBE_SUBTITLES_UNAVAILABLE" } });
  });

  test("rejects an explicit auto request when the video only has creator captions", async () => {
    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}`, origin: "auto" });
    expect(response.status).toBe(201);

    currentTracks = [manualTrack];
    const unavailable = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}`, origin: "auto" });
    expect(unavailable.status).toBe(400);
    expect(await unavailable.json()).toMatchObject({ error: { code: "YOUTUBE_SUBTITLES_UNAVAILABLE" } });
  });

  test("creates a Session from the video when asked", async () => {
    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}`, createSession: true });

    expect(response.status).toBe(201);
    const body = await response.json() as YouTubeImportBody;
    const created = [...sessions.values()];
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      name: "A French film",
      sourceType: "YouTube",
      sourceTitle: "A French film",
      sourceDetail: "A channel",
      sourceUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    });
    expect(created[0]!.encounteredAt?.toISOString()).toBe("2024-01-02T00:00:00.000Z");
    expect(body.import.captureSessionId).toBe(created[0]!.id);
  });

  test("removes the new Session when the import insert loses the active-import race", async () => {
    const racingRepository = new FakeVideoImportRepository();
    racingRepository.create = async () => {
      throw new Error('duplicate key value violates unique constraint "video_imports_active_youtube_unique"');
    };
    const racingService = new VideoImportService({
      repository: racingRepository,
      sessions: sessionsStub,
      inbox,
      captures: { deleteMany: async () => ({ deletedCount: 0 }) },
      youtube,
    });
    const racingApp = createApp({
      config: testConfig,
      authService,
      videoImportService: racingService,
      readiness: new StaticReadinessCheck(),
      writeLog: () => {},
    });

    const response = await racingApp.request("/api/v1/video-imports/youtube", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ url: `https://youtu.be/${VIDEO_ID}`, createSession: true }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });
    expect([...sessions.values()]).toHaveLength(0);
  });

  test("rejects an unknown Session", async () => {
    const response = await createYouTube({
      url: `https://youtu.be/${VIDEO_ID}`,
      captureSessionId: crypto.randomUUID(),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_SESSION_NOT_FOUND" } });
  });

  test("blocks a second active import of the same video", async () => {
    imports.seed({
      sourceKind: "youtube_url",
      sourceVideoId: VIDEO_ID,
      status: "processing",
    });

    const response = await createYouTube({ url: `https://youtu.be/${VIDEO_ID}` });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });
  });

  test("retries a failed YouTube import even when no cue was ever created", async () => {
    const record = imports.seed({
      sourceKind: "youtube_url",
      sourceVideoId: VIDEO_ID,
      sourceFilename: `${VIDEO_ID}.mp4`,
      status: "failed",
      failedCues: 0,
      totalCues: 0,
      sourceDeletedAt: null,
    });

    const response = await app.request(`/api/v1/video-imports/${record.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });

    expect(response.status).toBe(200);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import).toMatchObject({
      id: record.id,
      status: "queued",
      failedCues: 0,
      totalCues: 0,
      runRequestedAt: expect.any(String),
    });
  });

  test("keeps the failed-cue requirement for non-YouTube imports", async () => {
    const record = imports.seed({ status: "completed", failedCues: 0 });
    const response = await app.request(`/api/v1/video-imports/${record.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NO_FAILED_CUES" } });
  });

  test("rejects retrying an active YouTube import", async () => {
    const record = imports.seed({
      sourceKind: "youtube_url",
      sourceVideoId: VIDEO_ID,
      sourceFilename: `${VIDEO_ID}.mp4`,
      status: "processing",
    });
    const response = await app.request(`/api/v1/video-imports/${record.id}/retry`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_ACTIVE" } });
  });

  test("canceling a YouTube import deletes its work folder", async () => {
    const record = imports.seed({
      sourceKind: "youtube_url",
      sourceVideoId: VIDEO_ID,
      sourceFilename: `${VIDEO_ID}.mp4`,
      status: "processing",
    });

    const response = await app.request(`/api/v1/video-imports/${record.id}/cancel`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ removeFrames: false }),
    });

    expect(response.status).toBe(200);
    const body = await response.json() as YouTubeImportBody;
    expect(body.import.status).toBe("canceled");
    expect(youtubeCalls).toContainEqual({ action: "delete", value: record.id });
    expect(imports.imports.get(record.id)?.sourceDeletedAt).toBeInstanceOf(Date);
  });

  test("maps yt-dlp configuration failures to a retryable service error", async () => {
    const brokenService = new VideoImportService({
      repository: imports,
      sessions: sessionsStub,
      inbox,
      captures: { deleteMany: async () => ({ deletedCount: 0 }) },
      youtube: {
        ...youtube,
        lookup: async () => {
          throw new YouTubeError("YOUTUBE_NOT_CONFIGURED", "Cookies are missing.");
        },
      },
    });
    const brokenApp = createApp({
      config: testConfig,
      authService,
      videoImportService: brokenService,
      readiness: new StaticReadinessCheck(),
      writeLog: () => {},
    });

    const response = await brokenApp.request("/api/v1/video-imports/youtube", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ url: `https://youtu.be/${VIDEO_ID}` }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "YOUTUBE_NOT_CONFIGURED" } });
  });
});

describe("YouTube cookie API", () => {
  beforeEach(async () => {
    await rm(cookiePath, { force: true });
  });

  afterAll(async () => {
    await rm(cookiePath, { force: true });
  });

  function uploadCookies(bytes: BlobPart, filename = "cookies.txt") {
    const form = new FormData();
    form.set("file", new File([bytes], filename, { type: "text/plain" }));
    return app.request("/api/v1/youtube/cookies", {
      method: "PUT",
      headers: { cookie },
      body: form,
    });
  }

  test("requires a browser session for status, upload, and removal", async () => {
    expect((await app.request("/api/v1/youtube/cookies")).status).toBe(401);
    expect((await app.request("/api/v1/youtube/cookies", { method: "PUT" })).status).toBe(401);
    expect((await app.request("/api/v1/youtube/cookies", { method: "DELETE" })).status).toBe(401);
  });

  test("reports an empty cookie status before an upload", async () => {
    const response = await app.request("/api/v1/youtube/cookies", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { cookies: YouTubeCookieStatus };
    expect(body.cookies).toEqual({
      configured: false,
      writable: true,
      updatedAt: null,
      sizeBytes: null,
    });
  });

  test("saves an uploaded jar without returning cookie values", async () => {
    const response = await uploadCookies(YOUTUBE_JAR);
    expect(response.status).toBe(200);
    const body = await response.json() as { cookies: YouTubeCookieStatus };
    expect(body.cookies.configured).toBe(true);
    expect(body.cookies.sizeBytes).toBe(Buffer.byteLength(YOUTUBE_JAR));
    expect(JSON.stringify(body)).not.toContain("abc123");
    expect(JSON.stringify(body)).not.toContain("def456");
    expect((await stat(cookiePath)).mode & 0o777).toBe(0o600);

    const status = await app.request("/api/v1/youtube/cookies", { headers: { cookie } });
    const statusBody = await status.json() as { cookies: YouTubeCookieStatus };
    expect(statusBody.cookies.configured).toBe(true);
    expect(JSON.stringify(statusBody)).not.toContain("abc123");
  });

  test("rejects an upload without a file field", async () => {
    const form = new FormData();
    form.set("file-name", "cookies.txt");
    const response = await app.request("/api/v1/youtube/cookies", {
      method: "PUT",
      headers: { cookie },
      body: form,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "YOUTUBE_COOKIES_FILE_REQUIRED" },
    });
  });

  test("rejects an invalid jar and keeps the existing one", async () => {
    expect((await uploadCookies(YOUTUBE_JAR)).status).toBe(200);

    const response = await uploadCookies("not a cookie jar");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "YOUTUBE_COOKIES_INVALID" },
    });

    const status = await app.request("/api/v1/youtube/cookies", { headers: { cookie } });
    const body = await status.json() as { cookies: YouTubeCookieStatus };
    expect(body.cookies.configured).toBe(true);
    expect(body.cookies.sizeBytes).toBe(Buffer.byteLength(YOUTUBE_JAR));
  });

  test("rejects a jar over the size limit", async () => {
    const response = await uploadCookies(new Uint8Array(MAX_YOUTUBE_COOKIE_BYTES + 1));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: { code: "YOUTUBE_COOKIES_TOO_LARGE" },
    });
  });

  test("removes the uploaded jar", async () => {
    expect((await uploadCookies(YOUTUBE_JAR)).status).toBe(200);

    const response = await app.request("/api/v1/youtube/cookies", {
      method: "DELETE",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const body = await response.json() as { cookies: YouTubeCookieStatus };
    expect(body.cookies.configured).toBe(false);
    await expect(stat(cookiePath)).rejects.toBeDefined();
  });
});

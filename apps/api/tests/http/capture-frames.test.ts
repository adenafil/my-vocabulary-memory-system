import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureRecord, CaptureStatus } from "../../src/modules/captures/capture.repository";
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

const authRepository = new FakeAuthRepository();
const captureRepository = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captureRepository);
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const captureService = new CaptureService(captureRepository, storage, new FakeImageProcessor(), 60, encounters);
const encounterService = new EncounterService(encounters, captureRepository, terms);
const termService = new TermService(terms, { encounters, captures: captureRepository, storage, temporaryUrlTtlSeconds: 60 });
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  encounterService,
  termService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
let cookie = "";
const defaultVideoImportId = crypto.randomUUID();
const youtubeUrl = "https://www.youtube.com/watch?v=abcdefghijk";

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
  captureRepository.subtitleContexts.clear();
  captureRepository.videoCues.clear();
  captureRepository.frames.clear();
  captureRepository.mergeSnapshots.clear();
  encounters.encounters.clear();
  terms.terms.clear();
  storage.reset();
});

function addCapture(overrides: Partial<CaptureRecord> = {}): CaptureRecord {
  const id = overrides.id ?? crypto.randomUUID();
  const capture: CaptureRecord = {
    id,
    kind: "image",
    textContent: null,
    status: "inbox",
    objectKey: `captures/2026/09/${id}/display.webp`,
    originalFilename: "frame.webp",
    mimeType: "image/webp",
    byteSize: 10_000,
    width: 1204,
    height: 540,
    mediaVersion: 1,
    contentHash: `hash-${id}`,
    uploadedAt: new Date("2026-09-19T00:00:00Z"),
    updatedAt: new Date("2026-09-19T00:00:00Z"),
    ...overrides,
  };
  captureRepository.captures.set(id, {
    ...capture,
    frameStatus: null,
    frameRequestedAt: null,
    frameAttemptedAt: null,
    frameError: null,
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
    sourceUrl: capture.sourceUrl ?? null,
    encounteredAt: null,
    curatedAt: null,
    captureSessionId: capture.captureSessionId ?? null,
    sessionName: null,
    uploadBatchId: capture.uploadBatchId ?? null,
    batchCreatedAt: null,
    batchPosition: capture.batchPosition ?? null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
    frameCount: 0,
  });
  storage.objects.set(capture.objectKey!, {
    bytes: new Uint8Array([1, 2, 3]),
    metadata: { contentType: "image/webp" },
  });
  return capture;
}

type VideoFrameSeed = {
  id?: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
  contextText?: string | null;
  translation?: string | null;
  personalNote?: string | null;
  status?: CaptureStatus;
  videoImportId?: string;
  captureSessionId?: string | null;
  kind?: "image" | "moment";
};

function addVideoFrame(seed: VideoFrameSeed): string {
  const capture = addCapture({
    ...(seed.id ? { id: seed.id } : {}),
    subtitleStartMs: seed.startMs,
    subtitleEndMs: seed.endMs,
    sourceUrl: youtubeUrl,
    captureSessionId: seed.captureSessionId ?? null,
  });
  const stored = captureRepository.captures.get(capture.id)!;
  const kind = seed.kind ?? "image";
  captureRepository.captures.set(capture.id, {
    ...stored,
    kind,
    ...(kind === "moment" ? {
      objectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      mediaVersion: 1,
      contentHash: null,
      ocrStatus: "not_applicable" as const,
    } : {}),
    status: seed.status ?? "inbox",
    contextText: seed.contextText ?? null,
    contextSource: seed.contextText ? "subtitle" : null,
    translation: seed.translation ?? null,
    personalNote: seed.personalNote ?? null,
  });
  captureRepository.videoCues.set(capture.id, {
    id: capture.id,
    videoImportId: seed.videoImportId ?? defaultVideoImportId,
    position: seed.position,
    startMs: seed.startMs,
    endMs: seed.endMs,
    text: seed.text,
    kind: captureRepository.captures.get(capture.id)?.kind ?? "image",
  });
  return capture.id;
}

function mergeFrames(targetId: string, sourceCaptureIds: string[]) {
  return app.request(`/api/v1/captures/${targetId}/merge`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ sourceCaptureIds }),
  });
}

describe("merge frames API", () => {
  test("folds video frames into one capture with a carousel, merged context, and timestamp union", async () => {
    const sourceOne = addVideoFrame({
      position: 1,
      startMs: 1_000,
      endMs: 2_500,
      text: "First caption line.",
      contextText: "First source line.",
      translation: "First translation",
      personalNote: "First note",
    });
    const target = addVideoFrame({
      position: 2,
      startMs: 3_000,
      endMs: 4_500,
      text: "Target caption line.",
      contextText: "Target line.",
      translation: "Target translation",
      personalNote: "Target note",
    });
    const sourceTwo = addVideoFrame({
      position: 3,
      startMs: 5_000,
      endMs: 6_500,
      text: "third caption line",
      translation: "Third translation",
      personalNote: "Third note",
    });

    const response = await mergeFrames(target, [sourceOne, sourceTwo]);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      capture: {
        id: string;
        status: string;
        frameCount: number;
        subtitleStartMs: number;
        subtitleEndMs: number;
        contextText: string;
        translation: string;
        personalNote: string;
        frames: Array<{ id: string; sourceCaptureId: string; isPrimary: boolean; subtitleStartMs: number }>;
      };
      movedEncounterCount: number;
    };

    expect(body.capture.status).toBe("in_progress");
    expect(body.capture.frameCount).toBe(3);
    expect(body.capture.subtitleStartMs).toBe(1_000);
    expect(body.capture.subtitleEndMs).toBe(6_500);
    expect(body.capture.contextText).toBe("First source line. Target line. third caption line");
    expect(body.capture.translation).toBe("Target translation\n\n[00:00:01–00:00:02] First translation\n\n[00:00:05–00:00:06] Third translation");
    expect(body.capture.personalNote).toBe("Target note\n\n[00:00:01–00:00:02] First note\n\n[00:00:05–00:00:06] Third note");
    expect(body.capture.frames.map((frame) => frame.subtitleStartMs)).toEqual([1_000, 3_000, 5_000]);
    expect(body.capture.frames.map((frame) => frame.isPrimary)).toEqual([false, true, false]);
    expect(body.capture.frames.map((frame) => frame.sourceCaptureId)).toEqual([sourceOne, target, sourceTwo]);
    expect(body.movedEncounterCount).toBe(0);

    expect(captureRepository.captures.has(sourceOne)).toBe(false);
    expect(captureRepository.captures.has(sourceTwo)).toBe(false);
    expect(captureRepository.captures.get(target)?.frameCount).toBe(3);

    const list = await app.request("/api/v1/captures?status=in_progress&limit=20", { headers: { cookie } });
    expect(list.status).toBe(200);
    const listBody = await list.json() as { captures: Array<{ id: string; frameCount: number; videoImportId: string | null; videoCuePosition: number | null }> };
    expect(listBody.captures).toHaveLength(1);
    expect(listBody.captures[0]).toMatchObject({ id: target, frameCount: 3, videoImportId: defaultVideoImportId, videoCuePosition: 2 });

    const detail = await app.request(`/api/v1/captures/${target}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const detailBody = await detail.json() as { capture: { videoImportId: string | null; videoCuePosition: number | null } };
    expect(detailBody.capture).toMatchObject({ videoImportId: defaultVideoImportId, videoCuePosition: 2 });
  });

  test("keeps manually trimmed cue timing through a merge", async () => {
    const source = addVideoFrame({ position: 0, startMs: 1_000, endMs: 2_000, text: "Source caption." });
    const target = addVideoFrame({ position: 1, startMs: 3_000, endMs: 4_000, text: "Target caption." });

    const trimmed = await app.request(`/api/v1/captures/${source}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 1_500, subtitleEndMs: 2_200 }),
    });
    expect(trimmed.status).toBe(200);

    const response = await mergeFrames(target, [source]);
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: { subtitleStartMs: number; subtitleEndMs: number } };
    expect(body.capture.subtitleStartMs).toBe(1_500);
    expect(body.capture.subtitleEndMs).toBe(4_000);

    const split = await app.request(`/api/v1/captures/${target}/split`, {
      method: "POST",
      headers: { cookie },
    });
    expect(split.status).toBe(200);
    expect(captureRepository.captures.get(source)).toMatchObject({
      subtitleStartMs: 1_500,
      subtitleEndMs: 2_200,
    });
    expect(captureRepository.videoCues.get(source)).toMatchObject({ startMs: 1_000, endMs: 2_000 });
  });

  test("edits a merged window and restores pre-merge timing on split", async () => {
    const source = addVideoFrame({ position: 0, startMs: 1_000, endMs: 2_000, text: "Source caption." });
    const target = addVideoFrame({ position: 1, startMs: 3_000, endMs: 4_000, text: "Target caption." });

    expect((await mergeFrames(target, [source])).status).toBe(200);

    const trimmed = await app.request(`/api/v1/captures/${target}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 1_500, subtitleEndMs: 4_500 }),
    });
    expect(trimmed.status).toBe(200);
    expect(await trimmed.json()).toMatchObject({
      capture: { subtitleStartMs: 1_500, subtitleEndMs: 4_500 },
    });

    const split = await app.request(`/api/v1/captures/${target}/split`, {
      method: "POST",
      headers: { cookie },
    });
    expect(split.status).toBe(200);
    expect(captureRepository.captures.get(target)).toMatchObject({
      subtitleStartMs: 3_000,
      subtitleEndMs: 4_000,
    });
    expect(captureRepository.captures.get(source)).toMatchObject({
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
    });
  });

  test("restores every frame and the target's pre-merge state on split", async () => {
    const source = addVideoFrame({
      position: 0,
      startMs: 500,
      endMs: 1_500,
      text: "Source caption.",
      contextText: "Source context.",
      translation: "Source translation",
      personalNote: "Source note",
      status: "in_progress",
    });
    const target = addVideoFrame({
      position: 1,
      startMs: 2_000,
      endMs: 3_000,
      text: "Target caption.",
      contextText: "Target context.",
      translation: "Target translation",
      personalNote: "Target note",
      status: "inbox",
    });

    expect((await mergeFrames(target, [source])).status).toBe(200);

    const response = await app.request(`/api/v1/captures/${target}/split`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      capture: {
        id: string;
        status: string;
        frameCount: number;
        contextText: string;
        translation: string;
        personalNote: string;
        subtitleStartMs: number;
        subtitleEndMs: number;
        frames: Array<{ id: string }>;
      };
      restoredFrameCount: number;
    };

    expect(body.restoredFrameCount).toBe(2);
    expect(body.capture.status).toBe("inbox");
    expect(body.capture.frameCount).toBe(1);
    expect(body.capture.contextText).toBe("Target context.");
    expect(body.capture.translation).toBe("Target translation");
    expect(body.capture.personalNote).toBe("Target note");
    expect(body.capture.subtitleStartMs).toBe(2_000);
    expect(body.capture.subtitleEndMs).toBe(3_000);
    expect(body.capture.frames).toHaveLength(1);
    expect(body.capture.frames[0]?.id).toBe(target);

    expect(captureRepository.captures.get(source)).toMatchObject({
      status: "in_progress",
      contextText: "Source context.",
      translation: "Source translation",
      personalNote: "Source note",
      subtitleStartMs: 500,
      subtitleEndMs: 1_500,
    });
    expect(captureRepository.frames.has(target)).toBe(false);
    expect(captureRepository.mergeSnapshots.has(target)).toBe(false);

    const secondSplit = await app.request(`/api/v1/captures/${target}/split`, {
      method: "POST",
      headers: { cookie },
    });
    expect(secondSplit.status).toBe(409);
    expect((await secondSplit.json() as { error: { code: string } }).error.code).toBe("CAPTURE_NOT_MERGED");
  });

  test("serves secondary frame images and stops after deletion", async () => {
    const source = addVideoFrame({ position: 0, startMs: 0, endMs: 1_000, text: "First." });
    const target = addVideoFrame({ position: 1, startMs: 1_000, endMs: 2_000, text: "Second." });

    const merged = await mergeFrames(target, [source]);
    const mergedBody = await merged.json() as { capture: { frames: Array<{ id: string; sourceCaptureId: string }> } };
    const sourceFrame = mergedBody.capture.frames.find((frame) => frame.sourceCaptureId === source)!;
    const targetFrame = mergedBody.capture.frames.find((frame) => frame.sourceCaptureId === target)!;

    for (const frameId of [sourceFrame.id, targetFrame.id]) {
      const image = await app.request(`/api/v1/captures/${target}/frames/${frameId}/image`, { headers: { cookie } });
      expect(image.status).toBe(200);
      expect(image.headers.get("content-type")).toBe("image/webp");
      expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    }

    const foreign = await app.request(`/api/v1/captures/${target}/frames/${crypto.randomUUID()}/image`, { headers: { cookie } });
    expect(foreign.status).toBe(404);

    const deleted = await app.request(`/api/v1/captures/${target}`, { method: "DELETE", headers: { cookie } });
    expect(deleted.status).toBe(204);
    for (const id of [source, target]) {
      expect(storage.objects.has(`captures/2026/09/${id}/display.webp`)).toBe(false);
    }
    expect(captureRepository.frames.has(target)).toBe(false);
  });

  test("rejects non-video captures, non-contiguous cues, and mismatched imports", async () => {
    const normalImage = addCapture();
    expect((await mergeFrames(normalImage.id, [])).status).toBe(400);

    const first = addVideoFrame({ position: 0, startMs: 0, endMs: 1_000, text: "First." });
    const gap = addVideoFrame({ position: 2, startMs: 3_000, endMs: 4_000, text: "Gap." });
    const gapResponse = await mergeFrames(first, [gap]);
    expect(gapResponse.status).toBe(400);
    expect((await gapResponse.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_NOT_CONTIGUOUS");

    const otherImport = addVideoFrame({ position: 1, startMs: 1_000, endMs: 2_000, text: "Other.", videoImportId: crypto.randomUUID() });
    const otherVideoResponse = await mergeFrames(first, [otherImport]);
    expect(otherVideoResponse.status).toBe(400);
    expect((await otherVideoResponse.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_DIFFERENT_VIDEO");

    const nonVideo = await mergeFrames(first, [normalImage.id]);
    expect(nonVideo.status).toBe(400);
    expect((await nonVideo.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_VIDEO_ONLY");

    const self = await mergeFrames(first, [first]);
    expect(self.status).toBe(400);
    expect((await self.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_INVALID");
  });

  test("refuses to merge into a capture that already owns frames", async () => {
    const one = addVideoFrame({ position: 0, startMs: 0, endMs: 1_000, text: "One." });
    const two = addVideoFrame({ position: 1, startMs: 1_000, endMs: 2_000, text: "Two." });
    const three = addVideoFrame({ position: 2, startMs: 2_000, endMs: 3_000, text: "Three." });

    expect((await mergeFrames(one, [two])).status).toBe(200);
    const response = await mergeFrames(one, [three]);
    expect(response.status).toBe(409);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_ALREADY_MERGED");
  });
});

describe("encounter frames API", () => {
  async function mergePair() {
    const source = addVideoFrame({
      position: 0,
      startMs: 1_000,
      endMs: 2_000,
      text: "First caption.",
      contextText: "First source line.",
    });
    const target = addVideoFrame({
      position: 1,
      startMs: 3_000,
      endMs: 4_000,
      text: "Target caption.",
      contextText: "Target line.",
    });
    const response = await mergeFrames(target, [source]);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      capture: {
        frames: Array<{ id: string; sourceCaptureId: string; isPrimary: boolean; contextText: string | null }>;
      };
    };
    const sourceFrame = body.capture.frames.find((frame) => frame.sourceCaptureId === source)!;
    const targetFrame = body.capture.frames.find((frame) => frame.sourceCaptureId === target)!;
    return { target, sourceFrame, targetFrame };
  }

  test("stores the frame an encounter was linked from and exposes it on the term timeline", async () => {
    const { target, sourceFrame, targetFrame } = await mergePair();
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "source line",
      normalizedForm: "source line",
      partOfSpeech: "",
      generalNote: null,
    });

    const created = await app.request(`/api/v1/captures/${target}/encounters`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        termId: term.id,
        captureMediaId: sourceFrame.id,
        surfaceForm: "source line",
        meaningInContext: "from the first frame",
        recognition: "uncertain",
      }),
    });
    expect(created.status).toBe(201);
    expect((await created.json() as { encounter: { captureMediaId: string | null } }).encounter.captureMediaId)
      .toBe(sourceFrame.id);

    const detail = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const body = await detail.json() as {
      framesByCapture: Record<string, Array<{ id: string; imageUrl: string | null }>>;
      encounters: Array<{ frameId: string | null; capture: { contextText: string | null } }>;
    };
    expect(body.framesByCapture[target]?.map((frame) => frame.id)).toEqual([sourceFrame.id, targetFrame.id]);
    expect(body.framesByCapture[target]?.every((frame) => frame.imageUrl !== null)).toBeTrue();
    expect(body.encounters[0]).toMatchObject({
      frameId: sourceFrame.id,
      // The context line stays the merged moment's text, not the frame's.
      capture: { contextText: "First source line. Target line." },
    });
  });

  test("corrects a stored primary frame when the form belongs to another frame", async () => {
    const { target, sourceFrame, targetFrame } = await mergePair();
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "source line",
      normalizedForm: "source line",
      partOfSpeech: "",
      generalNote: null,
    });
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: target,
      termId: term.id,
      captureMediaId: targetFrame.id,
      surfaceForm: "source line",
      meaningInContext: "stale primary link",
      recognition: "unknown",
      note: null,
    });

    const detail = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const body = await detail.json() as {
      encounters: Array<{ frameId: string | null }>;
    };
    expect(body.encounters[0]?.frameId).toBe(sourceFrame.id);
  });

  test("resolves legacy encounters by form and falls back to the primary frame", async () => {
    const { target, sourceFrame, targetFrame } = await mergePair();
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "source line",
      normalizedForm: "source line",
      partOfSpeech: "",
      generalNote: null,
    });
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: target,
      termId: term.id,
      captureMediaId: null,
      surfaceForm: "source line",
      meaningInContext: "legacy match",
      recognition: "unknown",
      note: null,
    });
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: target,
      termId: term.id,
      captureMediaId: null,
      surfaceForm: "target line",
      meaningInContext: "primary fallback",
      recognition: "known",
      note: null,
    });

    const detail = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const body = await detail.json() as {
      encounters: Array<{ surfaceForm: string | null; frameId: string | null }>;
    };
    expect(body.encounters.map((encounter) => encounter.frameId)).toEqual([sourceFrame.id, targetFrame.id]);
  });

  test("uses the encounter's context to choose between frames that share a form", async () => {
    const source = addVideoFrame({
      position: 0,
      startMs: 1_000,
      endMs: 2_000,
      text: "First caption.",
      contextText: "The shared word appears first.",
    });
    const target = addVideoFrame({
      position: 1,
      startMs: 3_000,
      endMs: 4_000,
      text: "Target caption.",
      contextText: "The shared word appears second.",
    });
    const merged = await mergeFrames(target, [source]);
    expect(merged.status).toBe(200);
    const mergedBody = await merged.json() as {
      capture: { frames: Array<{ id: string; sourceCaptureId: string; contextText: string | null }> };
    };
    const sourceFrame = mergedBody.capture.frames.find((frame) => frame.sourceCaptureId === source)!;
    const targetFrame = mergedBody.capture.frames.find((frame) => frame.sourceCaptureId === target)!;

    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "shared word",
      normalizedForm: "shared word",
      partOfSpeech: "",
      generalNote: null,
    });
    const [threadItem] = (await captureRepository.saveThreadItems(target, [
      { text: "The shared word appears first." },
    ]))!;
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: target,
      termId: term.id,
      captureMediaId: null,
      threadItemId: threadItem!.id,
      surfaceForm: "shared word",
      meaningInContext: "context match",
      recognition: "unknown",
      note: null,
    });
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: target,
      termId: term.id,
      captureMediaId: null,
      surfaceForm: "shared word",
      meaningInContext: "context match",
      recognition: "known",
      note: null,
    });

    const detail = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const body = await detail.json() as {
      encounters: Array<{ meaningInContext: string | null; frameId: string | null }>;
    };
    // The first encounter is anchored to the source frame's text; the second
    // only has the merged capture context, which matches both frames equally.
    expect(body.encounters.map((encounter) => encounter.frameId)).toEqual([
      sourceFrame.id,
      targetFrame.id,
    ]);
  });

  test("rejects a frame that belongs to another capture", async () => {
    const first = await mergePair();
    const second = await mergePair();
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "source line",
      normalizedForm: "source line",
      partOfSpeech: "",
      generalNote: null,
    });

    const response = await app.request(`/api/v1/captures/${first.target}/encounters`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        termId: term.id,
        captureMediaId: second.sourceFrame.id,
        surfaceForm: "source line",
        recognition: "unknown",
      }),
    });

    expect(response.status).toBe(404);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("CAPTURE_FRAME_NOT_FOUND");
    expect([...encounters.encounters.values()].some((encounter) => encounter.termId === term.id)).toBeFalse();
  });
});

describe("merge moments API", () => {
  test("merges adjacent timestamp-only moments before any still exists", async () => {
    const source = addVideoFrame({
      kind: "moment",
      position: 0,
      startMs: 500,
      endMs: 1_500,
      text: "Source caption.",
      contextText: "Source context.",
      translation: "Source translation",
      personalNote: "Source note",
    });
    const target = addVideoFrame({
      kind: "moment",
      position: 1,
      startMs: 2_000,
      endMs: 3_000,
      text: "Target caption.",
      contextText: "Target context.",
      translation: "Target translation",
      personalNote: "Target note",
    });

    const response = await mergeFrames(target, [source]);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      capture: {
        kind: string;
        imageUrl: string | null;
        frameCount: number;
        subtitleStartMs: number;
        subtitleEndMs: number;
        contextText: string;
        translation: string;
        personalNote: string;
        frames: Array<{
          isPrimary: boolean;
          sourceCaptureId: string;
          imageUrl: string | null;
          mimeType: string | null;
          subtitleStartMs: number;
        }>;
      };
    };

    expect(body.capture.kind).toBe("moment");
    expect(body.capture.imageUrl).toBeNull();
    expect(body.capture.frameCount).toBe(2);
    expect(body.capture.subtitleStartMs).toBe(500);
    expect(body.capture.subtitleEndMs).toBe(3_000);
    expect(body.capture.contextText).toBe("Source context. Target context.");
    expect(body.capture.translation).toBe("Target translation\n\n[00:00:00–00:00:01] Source translation");
    expect(body.capture.personalNote).toBe("Target note\n\n[00:00:00–00:00:01] Source note");
    expect(body.capture.frames.map((frame) => frame.subtitleStartMs)).toEqual([500, 2_000]);
    expect(body.capture.frames.map((frame) => frame.isPrimary)).toEqual([false, true]);
    expect(body.capture.frames.map((frame) => frame.sourceCaptureId)).toEqual([source, target]);
    expect(body.capture.frames.every((frame) => frame.imageUrl === null)).toBe(true);
    expect(body.capture.frames.every((frame) => frame.mimeType === null)).toBe(true);
    expect(captureRepository.captures.has(source)).toBe(false);
  });

  test("rejects a mix of image frames and moments", async () => {
    const moment = addVideoFrame({ kind: "moment", position: 0, startMs: 0, endMs: 1_000, text: "Moment." });
    const image = addVideoFrame({ position: 1, startMs: 1_000, endMs: 2_000, text: "Image." });

    const response = await mergeFrames(moment, [image]);
    expect(response.status).toBe(400);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("MERGE_FRAMES_KIND_MISMATCH");
  });

  test("split restores moments and discards a still generated after the merge", async () => {
    const source = addVideoFrame({ kind: "moment", position: 0, startMs: 0, endMs: 1_000, text: "Source.", contextText: "Source context." });
    const target = addVideoFrame({ kind: "moment", position: 1, startMs: 1_000, endMs: 2_000, text: "Target.", contextText: "Target context." });
    expect((await mergeFrames(target, [source])).status).toBe(200);

    expect((await requestFrame(target)).status).toBe(202);
    const [claimed] = await captureRepository.claimFrameRequests([target]);
    expect(claimed).toBeDefined();
    const generatedKey = `captures/2026/09/${target}/generated.webp`;
    storage.objects.set(generatedKey, {
      bytes: new Uint8Array([4, 5, 6]),
      metadata: { contentType: "image/webp" },
    });
    expect(await captureRepository.completeFrame(target, {
      frameAttemptId: claimed!.frameAttemptId,
      sourceUrl: claimed!.sourceUrl,
      contextText: claimed!.contextText,
      subtitleStartMs: claimed!.subtitleStartMs,
      subtitleEndMs: claimed!.subtitleEndMs,
      objectKey: generatedKey,
      originalFilename: "still.webp",
      byteSize: 3,
      width: 100,
      height: 50,
    })).toBe(true);

    const generated = await app.request(`/api/v1/captures/${target}`, { headers: { cookie } });
    const generatedBody = await generated.json() as {
      capture: { kind: string; frames: Array<{ isPrimary: boolean; imageUrl: string | null }> };
    };
    expect(generatedBody.capture.kind).toBe("image");
    expect(generatedBody.capture.frames.find((frame) => frame.isPrimary)?.imageUrl).toContain("ttl=60");

    const split = await app.request(`/api/v1/captures/${target}/split`, {
      method: "POST",
      headers: { cookie },
    });
    expect(split.status).toBe(200);
    const body = await split.json() as {
      capture: {
        kind: string;
        imageUrl: string | null;
        frameCount: number;
        frames: unknown[];
        contextText: string;
        subtitleStartMs: number;
        subtitleEndMs: number;
      };
    };
    expect(body.capture.kind).toBe("moment");
    expect(body.capture.imageUrl).toBeNull();
    expect(body.capture.frameCount).toBe(0);
    expect(body.capture.frames).toEqual([]);
    expect(body.capture.contextText).toBe("Target context.");
    expect(body.capture.subtitleStartMs).toBe(1_000);
    expect(body.capture.subtitleEndMs).toBe(2_000);

    expect(captureRepository.captures.get(source)).toMatchObject({ kind: "moment", objectKey: null });
    expect(captureRepository.captures.get(target)).toMatchObject({ kind: "moment", objectKey: null });
    expect(captureRepository.frames.has(target)).toBe(false);
    expect(captureRepository.deletionJobs).toContain(generatedKey);
  });
});

type MomentSeed = {
  id?: string;
  sourceUrl?: string | null;
  contextText?: string | null;
  subtitleStartMs?: number | null;
  subtitleEndMs?: number | null;
};

function addMoment(seed: MomentSeed = {}): string {
  const id = seed.id ?? crypto.randomUUID();
  addCapture({ id });
  const stored = captureRepository.captures.get(id)!;
  captureRepository.captures.set(id, {
    ...stored,
    kind: "moment",
    textContent: null,
    objectKey: null,
    originalFilename: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    contextText: seed.contextText ?? "Saved caption",
    contextSource: "subtitle",
    sourceType: "YouTube",
    sourceTitle: "A film",
    sourceDetail: "A channel",
    sourceUrl: seed.sourceUrl === undefined ? youtubeUrl : seed.sourceUrl,
    subtitleStartMs: seed.subtitleStartMs === undefined ? 1_000 : seed.subtitleStartMs,
    subtitleEndMs: seed.subtitleEndMs === undefined ? 2_000 : seed.subtitleEndMs,
    ocrStatus: "not_applicable",
    frameStatus: null,
    frameRequestedAt: null,
    frameAttemptedAt: null,
    frameError: null,
    frameCount: 0,
  });
  return id;
}

function requestFrame(captureId: string) {
  return app.request(`/api/v1/captures/${captureId}/frame`, {
    method: "POST",
    headers: { cookie },
  });
}

describe("on-demand frame API", () => {
  test("queues one timestamp-only moment and returns the queued state", async () => {
    const id = addMoment();
    const response = await requestFrame(id);
    expect(response.status).toBe(202);
    const body = await response.json() as {
      capture: {
        id: string;
        kind: string;
        imageUrl: string | null;
        frameStatus: string | null;
        frameRequestedAt: string | null;
      };
    };
    expect(body.capture).toMatchObject({
      id,
      kind: "moment",
      imageUrl: null,
      frameStatus: "queued",
    });
    expect(body.capture.frameRequestedAt).toBeString();
    expect(captureRepository.captures.get(id)).toMatchObject({ frameStatus: "queued" });

    // A second request while the row is already queued is a quiet no-op.
    const repeated = await requestFrame(id);
    expect(repeated.status).toBe(202);
    expect((await repeated.json() as { capture: { frameStatus: string } }).capture.frameStatus).toBe("queued");
  });

  test("rejects images, missing captures, and moments without a source", async () => {
    const image = addCapture();
    const imageResponse = await requestFrame(image.id);
    expect(imageResponse.status).toBe(409);
    expect((await imageResponse.json() as { error: { code: string } }).error.code).toBe("CAPTURE_NOT_MOMENT");

    const missing = await requestFrame(crypto.randomUUID());
    expect(missing.status).toBe(404);
    expect((await missing.json() as { error: { code: string } }).error.code).toBe("CAPTURE_NOT_FOUND");

    const noSource = addMoment({ sourceUrl: null });
    const noSourceResponse = await requestFrame(noSource);
    expect(noSourceResponse.status).toBe(409);
    expect((await noSourceResponse.json() as { error: { code: string } }).error.code).toBe("CAPTURE_MOMENT_SOURCE_MISSING");
    expect(captureRepository.captures.get(noSource)?.frameStatus).toBeNull();
  });

  test("bulk queue requests only moments with a source", async () => {
    const moment = addMoment();
    const image = addCapture();
    const noSource = addMoment({ sourceUrl: null });

    const response = await app.request("/api/v1/captures/frames", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ captureIds: [moment, image.id, noSource] }),
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ requestedCount: 1, skippedCount: 2 });
    expect(captureRepository.captures.get(moment)?.frameStatus).toBe("queued");
    expect(captureRepository.captures.get(moment)?.frameRequestedAt).toBeInstanceOf(Date);
    expect(captureRepository.captures.get(noSource)?.frameStatus).toBeNull();
  });

  test("bulk queue rejects an empty selection and unknown captures", async () => {
    const empty = await app.request("/api/v1/captures/frames", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ captureIds: [] }),
    });
    expect(empty.status).toBe(400);

    const missing = await app.request("/api/v1/captures/frames", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ captureIds: [crypto.randomUUID()] }),
    });
    expect(missing.status).toBe(404);
  });
});

import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureRecord } from "../../src/modules/captures/capture.repository";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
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
    originalFilename: "example.jpeg",
    mimeType: "image/webp",
    byteSize: 10_000,
    width: 1204,
    height: 540,
    mediaVersion: 1,
    contentHash: "private-content-hash",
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
    sourceUrl: null,
    encounteredAt: null,
    curatedAt: null,
    captureSessionId: capture.captureSessionId ?? null,
    sessionName: null,
    uploadBatchId: capture.uploadBatchId ?? null,
    batchCreatedAt: null,
    batchPosition: capture.batchPosition ?? null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  });
  storage.objects.set(capture.objectKey!, {
    bytes: new Uint8Array(),
    metadata: { contentType: "image/webp" },
  });
  return capture;
}

describe("capture read API", () => {
  test("requires authentication for inbox and detail", async () => {
    expect((await app.request("/api/v1/captures")).status).toBe(401);
    expect((await app.request(`/api/v1/captures/${crypto.randomUUID()}`)).status).toBe(401);
    expect((await app.request(`/api/v1/captures/${crypto.randomUUID()}/subtitle-context`)).status).toBe(401);
  });

  test("explores curated and in-progress captures with all linked terms and a cursor", async () => {
    const first = addCapture({ id: "00000000-0000-4000-8000-000000000011", status: "curated", uploadedAt: new Date("2026-09-20T00:00:00Z"), kind: "text", textContent: "A useful article passage." });
    const second = addCapture({ id: "00000000-0000-4000-8000-000000000012", status: "in_progress", uploadedAt: new Date("2026-09-19T00:00:00Z") });
    addCapture({ id: "00000000-0000-4000-8000-000000000013", status: "inbox", uploadedAt: new Date("2026-09-21T00:00:00Z") });
    const one = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "verb phrase" });
    const two = await terms.create({ id: crypto.randomUUID(), canonicalForm: "useful", normalizedForm: "useful", partOfSpeech: "adjective" });
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: one.id, surfaceForm: "shell out", meaningInContext: "pay" });
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: two.id, note: "Remember this usage" });
    await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: one.id });
    captureRepository.encounterCaptureIds = new Set([first.id, second.id]);

    const page = await app.request("/api/v1/captures/explore?limit=1&sort=newest", { headers: { cookie } });
    expect(page.status).toBe(200);
    const body = await page.json() as { captures: Array<{ id: string; imageUrl?: string | null; encounters: Array<{ term: { canonicalForm: string } }> }>; nextCursor: string | null };
    expect(body.captures.map(capture => capture.id)).toEqual([first.id]);
    expect(body.captures[0]?.encounters.map(encounter => encounter.term.canonicalForm)).toEqual(["shell out", "useful"]);
    expect(body.nextCursor).toBeTruthy();

    const next = await app.request(`/api/v1/captures/explore?limit=1&sort=newest&cursor=${encodeURIComponent(body.nextCursor!)}`, { headers: { cookie } });
    const nextBody = await next.json() as { captures: Array<{ id: string }> };
    expect(nextBody.captures.map(capture => capture.id)).toEqual([second.id]);
    captureRepository.encounterCaptureIds = undefined;
  });

  test("continues scanning when more than 200 non-explore captures precede eligible captures", async () => {
    for (let index = 0; index < 205; index += 1) {
      addCapture({ id: crypto.randomUUID(), status: "inbox", uploadedAt: new Date(2026, 8, 25, 0, 0, index) });
    }
    const eligible = addCapture({ id: "00000000-0000-4000-8000-000000000099", status: "curated", uploadedAt: new Date("2026-09-20T00:00:00Z") });
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "afterward", normalizedForm: "afterward", partOfSpeech: "adverb", generalNote: "Term-level note" });
    await encounters.create({ id: crypto.randomUUID(), captureId: eligible.id, termId: term.id });
    captureRepository.encounterCaptureIds = new Set([eligible.id]);

    const response = await app.request("/api/v1/captures/explore?limit=1&sort=random&seed=feed-one", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ id: string }> };
    expect(body.captures.map(capture => capture.id)).toEqual([eligible.id]);
    captureRepository.encounterCaptureIds = undefined;
  });

  test("paginates cleanly when the requested page ends at a repository batch boundary", async () => {
    const eligibleIds: string[] = [];
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "boundary", normalizedForm: "boundary", partOfSpeech: "noun" });
    for (let index = 0; index < 31; index += 1) {
      const capture = addCapture({ id: crypto.randomUUID(), status: "curated", uploadedAt: new Date(2026, 8, 20, 0, 0, index) });
      eligibleIds.push(capture.id);
      await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id });
    }
    captureRepository.encounterCaptureIds = new Set(eligibleIds);

    const first = await app.request("/api/v1/captures/explore?limit=30&sort=random&seed=feed-one", { headers: { cookie } });
    const firstBody = await first.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(first.status).toBe(200);
    expect(firstBody.captures).toHaveLength(30);
    expect(firstBody.nextCursor).toBeTruthy();

    const next = await app.request(`/api/v1/captures/explore?limit=30&sort=random&seed=feed-one&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    const nextBody = await next.json() as { captures: Array<{ id: string }> };
    expect(next.status).toBe(200);
    expect(nextBody.captures).toHaveLength(1);
    captureRepository.encounterCaptureIds = undefined;
  });

  test("requires a random seed and rejects a cursor from another random run", async () => {
    expect((await app.request("/api/v1/captures/explore?sort=random", { headers: { cookie } })).status).toBe(400);
    const first = addCapture({ id: "00000000-0000-4000-8000-000000000071", status: "curated" });
    const second = addCapture({ id: "00000000-0000-4000-8000-000000000072", status: "curated" });
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "seeded", normalizedForm: "seeded", partOfSpeech: "noun" });
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: term.id });
    await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: term.id });
    captureRepository.encounterCaptureIds = new Set([first.id, second.id]);
    const page = await app.request("/api/v1/captures/explore?limit=1&sort=random&seed=first-run", { headers: { cookie } });
    expect(page.status).toBe(200);
    const populated = await app.request("/api/v1/captures/explore?limit=1&sort=random&seed=first-run", { headers: { cookie } });
    const populatedBody = await populated.json() as { nextCursor: string | null };
    expect(populatedBody.nextCursor).toBeTruthy();
    const mismatched = await app.request(`/api/v1/captures/explore?limit=1&sort=random&seed=second-run&cursor=${encodeURIComponent(populatedBody.nextCursor!)}`, { headers: { cookie } });
    expect(mismatched.status).toBe(400);
    captureRepository.encounterCaptureIds = undefined;
  });

  test("defaults an unqualified explore request to newest order", async () => {
    const response = await app.request("/api/v1/captures/explore?limit=1", { headers: { cookie } });
    expect(response.status).toBe(200);
  });

  test("lists newest inbox captures with temporary display URLs", async () => {
    addCapture({ id: "00000000-0000-4000-8000-000000000001", uploadedAt: new Date("2026-09-18T00:00:00Z") });
    const newest = addCapture({ id: "00000000-0000-4000-8000-000000000002", uploadedAt: new Date("2026-09-19T00:00:00Z") });
    addCapture({ id: "00000000-0000-4000-8000-000000000003", status: "archived", uploadedAt: new Date("2026-09-20T00:00:00Z") });

    const response = await app.request("/api/v1/captures?status=inbox&limit=1", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      captures: Array<Record<string, unknown> & { id: string; imageUrl: string }>;
      nextCursor: string | null;
    };
    expect(body.captures).toHaveLength(1);
    expect(body.captures[0]).toMatchObject({ id: newest.id, status: "inbox" });
    expect(body.captures[0]?.imageUrl).toContain("ttl=60");
    expect(body.captures[0]?.objectKey).toBeUndefined();
    expect(body.captures[0]?.contentHash).toBeUndefined();
    expect(body.nextCursor).toBeTruthy();

    const nextResponse = await app.request(
      `/api/v1/captures?status=inbox&limit=1&cursor=${encodeURIComponent(body.nextCursor!)}`,
      { headers: { cookie } },
    );
    const nextBody = await nextResponse.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(nextBody.captures[0]?.id).toBe("00000000-0000-4000-8000-000000000001");
    expect(nextBody.nextCursor).toBeNull();
  });

  test("lists oldest inbox captures first across pages", async () => {
    addCapture({ id: "00000000-0000-4000-8000-000000000011", uploadedAt: new Date("2026-09-18T00:00:00Z") });
    addCapture({ id: "00000000-0000-4000-8000-000000000012", uploadedAt: new Date("2026-09-19T00:00:00Z") });

    const first = await app.request("/api/v1/captures?status=inbox&limit=1&sort=oldest", { headers: { cookie } });
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(firstBody.captures[0]?.id).toBe("00000000-0000-4000-8000-000000000011");

    const second = await app.request(`/api/v1/captures?status=inbox&limit=1&sort=oldest&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    const secondBody = await second.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(secondBody.captures[0]?.id).toBe("00000000-0000-4000-8000-000000000012");
    expect(secondBody.nextCursor).toBeNull();
  });

  test("requires a seed for random order and keeps it stable across pages", async () => {
    expect((await app.request("/api/v1/captures?status=inbox&sort=random", { headers: { cookie } })).status).toBe(400);

    for (let index = 0; index < 5; index += 1) {
      addCapture({ id: `00000000-0000-4000-8000-0000000000${21 + index}`, uploadedAt: new Date(`2026-09-${10 + index}T00:00:00Z`) });
    }
    const seed = "session-seed-1";
    const walk = async () => {
      const ids: string[] = [];
      let cursor: string | null = null;
      for (;;) {
        const response = await app.request(`/api/v1/captures?status=inbox&limit=2&sort=random&seed=${seed}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { headers: { cookie } });
        expect(response.status).toBe(200);
        const body = await response.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
        ids.push(...body.captures.map(capture => capture.id));
        if (!body.nextCursor) break;
        cursor = body.nextCursor;
      }
      return ids;
    };
    const firstWalk = await walk();
    expect(firstWalk).toHaveLength(5);
    expect(new Set(firstWalk).size).toBe(5);
    expect(await walk()).toEqual(firstWalk);
  });

  test("rejects a cursor that does not match the requested sort or seed", async () => {
    addCapture({ id: "00000000-0000-4000-8000-000000000031", uploadedAt: new Date("2026-09-18T00:00:00Z") });
    addCapture({ id: "00000000-0000-4000-8000-000000000032", uploadedAt: new Date("2026-09-19T00:00:00Z") });

    const newest = await app.request("/api/v1/captures?status=inbox&limit=1&sort=newest", { headers: { cookie } });
    const newestBody = await newest.json() as { nextCursor: string | null };
    expect((await app.request(`/api/v1/captures?status=inbox&limit=1&sort=oldest&cursor=${encodeURIComponent(newestBody.nextCursor!)}`, { headers: { cookie } })).status).toBe(400);

    const seeded = await app.request("/api/v1/captures?status=inbox&limit=1&sort=random&seed=seed-a", { headers: { cookie } });
    const seededBody = await seeded.json() as { nextCursor: string | null };
    expect((await app.request(`/api/v1/captures?status=inbox&limit=1&sort=random&seed=seed-b&cursor=${encodeURIComponent(seededBody.nextCursor!)}`, { headers: { cookie } })).status).toBe(400);
  });

  test("searches every word in context and in text-capture passages", async () => {
    const fancy = addCapture({ id: "00000000-0000-4000-8000-000000000051", uploadedAt: new Date("2026-09-20T00:00:00Z") });
    captureRepository.captures.set(fancy.id, {
      ...captureRepository.captures.get(fancy.id)!,
      contextText: "Well, Miss Fancy School, not very chatty today?",
    });
    const textOnly = addCapture({
      id: "00000000-0000-4000-8000-000000000052",
      status: "inbox",
      kind: "text",
      textContent: "Fancy School chatty",
      objectKey: null,
      mimeType: null,
      byteSize: null,
      contentHash: null,
      uploadedAt: new Date("2026-09-21T00:00:00Z"),
    });
    captureRepository.captures.set(textOnly.id, {
      ...captureRepository.captures.get(textOnly.id)!,
      contextText: "A different line entirely.",
    });
    const imageText = addCapture({ id: "00000000-0000-4000-8000-000000000054", uploadedAt: new Date("2026-09-22T00:00:00Z") });
    captureRepository.captures.set(imageText.id, {
      ...captureRepository.captures.get(imageText.id)!,
      textContent: "Fancy school chatty on an image",
      contextText: "Nothing to see here.",
    });
    const archived = addCapture({ id: "00000000-0000-4000-8000-000000000053", status: "archived" });
    captureRepository.captures.set(archived.id, {
      ...captureRepository.captures.get(archived.id)!,
      contextText: "Fancy school is chatty.",
    });

    const response = await app.request(`/api/v1/captures?status=inbox&query=${encodeURIComponent("chatty? FANCY")}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ id: string }> };
    expect(body.captures.map(capture => capture.id)).toEqual([textOnly.id, fancy.id]);

    const counts = await app.request(`/api/v1/captures/counts?query=${encodeURIComponent("chatty, fancy")}`, { headers: { cookie } });
    expect(counts.status).toBe(200);
    expect(await counts.json()).toMatchObject({
      total: 3,
      byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 1 },
    });

    const unknown = await app.request("/api/v1/captures?query=absent", { headers: { cookie } });
    expect((await unknown.json() as { captures: unknown[] }).captures).toEqual([]);

    const tooLong = await app.request(`/api/v1/captures?query=${"a".repeat(201)}`, { headers: { cookie } });
    expect(tooLong.status).toBe(400);
  });

  test("keeps a canonical context search across pages and rejects a cursor from another search", async () => {
    const first = addCapture({ id: "00000000-0000-4000-8000-000000000061", uploadedAt: new Date("2026-09-19T00:00:00Z") });
    const second = addCapture({ id: "00000000-0000-4000-8000-000000000062", uploadedAt: new Date("2026-09-18T00:00:00Z") });
    for (const capture of [first, second]) {
      captureRepository.captures.set(capture.id, {
        ...captureRepository.captures.get(capture.id)!,
        contextText: "Alpha beta gamma.",
      });
    }

    const page = await app.request(`/api/v1/captures?status=inbox&limit=1&query=${encodeURIComponent("beta alpha")}`, { headers: { cookie } });
    expect(page.status).toBe(200);
    const pageBody = await page.json() as { captures: Array<{ id: string }>; nextCursor: string | null };
    expect(pageBody.captures.map(capture => capture.id)).toEqual([first.id]);
    expect(pageBody.nextCursor).toBeTruthy();

    const next = await app.request(`/api/v1/captures?status=inbox&limit=1&query=${encodeURIComponent("beta, alpha!")}&cursor=${encodeURIComponent(pageBody.nextCursor!)}`, { headers: { cookie } });
    expect(next.status).toBe(200);
    expect((await next.json() as { captures: Array<{ id: string }> }).captures.map(capture => capture.id)).toEqual([second.id]);

    const mismatched = await app.request(`/api/v1/captures?status=inbox&limit=1&query=${encodeURIComponent("alpha beta")}&cursor=${encodeURIComponent(pageBody.nextCursor!)}`, { headers: { cookie } });
    expect(mismatched.status).toBe(400);
    expect(await mismatched.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  test("returns capture detail with a temporary display URL and nullable curation fields", async () => {
    const capture = addCapture();
    const response = await app.request(`/api/v1/captures/${capture.id}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: Record<string, unknown> & { imageUrl: string } };
    expect(body.capture).toMatchObject({
      id: capture.id,
      status: "inbox",
      contextText: null,
      translation: null,
      encounteredAt: null,
    });
    expect(body.capture.imageUrl).toContain("ttl=60");
    expect(body.capture.objectKey).toBeUndefined();
    expect(body.capture.contentHash).toBeUndefined();
  });

  test("returns nearby subtitle cues for a frame, nearest first", async () => {
    const capture = addCapture({ subtitleStartMs: 5_000, subtitleEndMs: 7_000 });
    const context = {
      source: "video" as const,
      current: { id: capture.id, position: 2, startMs: 5_000, endMs: 7_000, text: "money kicks", kind: "image" as const },
      previous: [
        { id: crypto.randomUUID(), position: 1, startMs: 3_000, endMs: 4_500, text: "telling you just how much money", kind: "image" as const },
        { id: crypto.randomUUID(), position: 0, startMs: 1_000, endMs: 2_500, text: "They keep", kind: "image" as const },
      ],
      next: [
        { id: crypto.randomUUID(), position: 3, startMs: 7_200, endMs: 9_000, text: "in, I'm buying a house right here.", kind: "image" as const },
      ],
    };
    captureRepository.subtitleContexts.set(capture.id, context);

    const response = await app.request(`/api/v1/captures/${capture.id}/subtitle-context`, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(context);
  });

  test("limits nearby subtitle cues to the requested window", async () => {
    const capture = addCapture({ subtitleStartMs: 6_000, subtitleEndMs: 6_900 });
    const previous = Array.from({ length: 6 }, (_, index) => ({
      id: crypto.randomUUID(),
      position: 5 - index,
      startMs: (5 - index) * 1_000,
      endMs: (5 - index) * 1_000 + 900,
      text: `Previous ${5 - index}`,
      kind: "image" as const,
    }));
    const next = Array.from({ length: 6 }, (_, index) => ({
      id: crypto.randomUUID(),
      position: 7 + index,
      startMs: (7 + index) * 1_000,
      endMs: (7 + index) * 1_000 + 900,
      text: `Next ${7 + index}`,
      kind: "image" as const,
    }));
    captureRepository.subtitleContexts.set(capture.id, {
      source: "video",
      current: { id: capture.id, position: 6, startMs: 6_000, endMs: 6_900, text: "Current line.", kind: "image" },
      previous,
      next,
    });

    const response = await app.request(`/api/v1/captures/${capture.id}/subtitle-context?limit=5`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { previous: Array<{ position: number }>; next: Array<{ position: number }> };
    expect(body.previous.map((cue) => cue.position)).toEqual([5, 4, 3, 2, 1]);
    expect(body.next.map((cue) => cue.position)).toEqual([7, 8, 9, 10, 11]);
    expect(captureRepository.lastSubtitleContextLimit).toBe(5);

    const defaults = await app.request(`/api/v1/captures/${capture.id}/subtitle-context`, { headers: { cookie } });
    expect(defaults.status).toBe(200);
    const defaultBody = await defaults.json() as { previous: unknown[]; next: unknown[] };
    expect(defaultBody.previous).toHaveLength(3);
    expect(defaultBody.next).toHaveLength(3);
    expect(captureRepository.lastSubtitleContextLimit).toBe(3);

    expect((await app.request(`/api/v1/captures/${capture.id}/subtitle-context?limit=19`, { headers: { cookie } })).status).toBe(200);
    for (const limit of ["0", "20", "abc"]) {
      expect((await app.request(`/api/v1/captures/${capture.id}/subtitle-context?limit=${limit}`, { headers: { cookie } })).status).toBe(400);
    }
  });

  test("reports unavailable subtitle context and validates the capture id", async () => {
    const capture = addCapture();
    const unavailable = await app.request(`/api/v1/captures/${capture.id}/subtitle-context`, { headers: { cookie } });
    expect(unavailable.status).toBe(404);
    expect(await unavailable.json()).toMatchObject({ error: { code: "SUBTITLE_CONTEXT_UNAVAILABLE" } });

    const unknown = await app.request(`/api/v1/captures/${crypto.randomUUID()}/subtitle-context`, { headers: { cookie } });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "CAPTURE_NOT_FOUND" } });

    expect((await app.request("/api/v1/captures/not-a-uuid/subtitle-context", { headers: { cookie } })).status).toBe(400);
  });

  test("lists a partial capture without a display image as a null image URL", async () => {
    const capture = addCapture();
    captureRepository.captures.set(capture.id, {
      ...captureRepository.captures.get(capture.id)!,
      objectKey: null,
      contentHash: null,
    });
    const response = await app.request("/api/v1/captures", { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      captures: [{ id: capture.id, imageUrl: null }],
    });
  });

  test("returns structured errors for unknown captures and invalid query values", async () => {
    expect((await app.request(`/api/v1/captures/${crypto.randomUUID()}`, { headers: { cookie } })).status).toBe(404);

    const invalidId = await app.request("/api/v1/captures/not-a-uuid", { headers: { cookie } });
    expect(invalidId.status).toBe(400);

    const invalidLimit = await app.request("/api/v1/captures?limit=51", { headers: { cookie } });
    expect(invalidLimit.status).toBe(400);
    expect(await invalidLimit.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });

    const invalidStatus = await app.request("/api/v1/captures?status=deleted", { headers: { cookie } });
    expect(invalidStatus.status).toBe(400);
    expect(await invalidStatus.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });

    const invalidCursor = await app.request("/api/v1/captures?cursor=not-a-cursor", { headers: { cookie } });
    expect(invalidCursor.status).toBe(400);
    expect(await invalidCursor.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });
});

describe("capture image download API", () => {
  test("requires authentication", async () => {
    expect((await app.request(`/api/v1/captures/${crypto.randomUUID()}/image`)).status).toBe(401);
  });

  test("returns the display image bytes with an inline filename", async () => {
    const capture = addCapture();
    storage.objects.set(capture.objectKey!, {
      bytes: new Uint8Array([1, 2, 3, 4]),
      metadata: { contentType: "image/webp" },
    });

    const response = await app.request(`/api/v1/captures/${capture.id}/image`, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/webp");
    expect(response.headers.get("content-disposition")).toContain(`wordkeep-capture-${capture.id}.webp`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  test("rejects unknown captures, invalid ids, and text captures", async () => {
    expect((await app.request(`/api/v1/captures/${crypto.randomUUID()}/image`, { headers: { cookie } })).status).toBe(404);
    expect((await app.request("/api/v1/captures/not-a-uuid/image", { headers: { cookie } })).status).toBe(400);

    const text = addCapture({
      id: "00000000-0000-4000-8000-000000000041",
      kind: "text",
      textContent: "Saved passage.",
      objectKey: null,
      mimeType: null,
      byteSize: null,
      contentHash: null,
    });
    const textResponse = await app.request(`/api/v1/captures/${text.id}/image`, { headers: { cookie } });
    expect(textResponse.status).toBe(404);
    expect(await textResponse.json()).toMatchObject({ error: { code: "CAPTURE_IMAGE_NOT_FOUND" } });
  });

  test("reports a missing object as an unavailable image", async () => {
    const capture = addCapture({ id: "00000000-0000-4000-8000-000000000042" });
    storage.objects.delete(capture.objectKey!);

    const response = await app.request(`/api/v1/captures/${capture.id}/image`, { headers: { cookie } });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_IMAGE_NOT_FOUND" } });
  });
});

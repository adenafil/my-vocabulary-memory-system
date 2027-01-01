import { beforeAll, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { CaptureSessionRecord } from "../../src/modules/capture-sessions/capture-session.repository";
import type { CaptureFrameRecord } from "../../src/modules/captures/capture.repository";
import { SessionTermService } from "../../src/modules/capture-sessions/session-term.service";
import type { SessionReadingPosition, SessionTermCounts, SessionTermListInput, SessionTermRepository, SessionTermRow, SessionTermSort } from "../../src/modules/capture-sessions/session-term.repository";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

const sessionId = crypto.randomUUID();
const session: CaptureSessionRecord = {
  id: sessionId,
  name: "Term session",
  sourceType: null,
  sourceTitle: null,
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  pinnedAt: null,
  createdAt: new Date("2026-09-01T00:00:00.000Z"),
  updatedAt: new Date("2026-09-01T00:00:00.000Z"),
};

const captures = {
  one: {
    id: crypto.randomUUID(),
    kind: "image" as const,
    status: "curated" as const,
    textContent: null,
    contextText: "First context",
    objectKey: "captures/test/one.webp",
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: "First source",
    sourceDetail: null,
    sourceUrl: null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    uploadedAt: new Date("2026-09-10T00:00:00.000Z"),
    encounteredAt: null,
    curatedAt: new Date("2026-09-11T00:00:00.000Z"),
  },
  two: {
    id: crypto.randomUUID(),
    kind: "text" as const,
    status: "in_progress" as const,
    textContent: "Second passage",
    contextText: null,
    objectKey: null,
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    uploadedAt: new Date("2026-09-12T00:00:00.000Z"),
    encounteredAt: null,
    curatedAt: null,
  },
};

const term = {
  id: crypto.randomUUID(),
  canonicalForm: "alpha",
  normalizedForm: "alpha",
  partOfSpeech: "noun",
};

function makeRow(
  id: string,
  createdAt: string,
  capture: SessionTermRow["capture"] = captures.one,
  overrides: Partial<SessionTermRow> = {},
): SessionTermRow {
  return {
    id,
    surfaceForm: "alpha form",
    meaningInContext: `Meaning for ${id}`,
    recognition: "unknown",
    note: null,
    createdAt: new Date(createdAt),
    captureMediaId: null,
    threadItem: null,
    term,
    capture,
    ...overrides,
  };
}

const rows = [
  makeRow(crypto.randomUUID(), "2026-09-10T12:00:00.000Z", captures.one),
  makeRow(crypto.randomUUID(), "2026-09-09T12:00:00.000Z", captures.one),
  makeRow(crypto.randomUUID(), "2026-09-08T12:00:00.000Z", captures.two),
];

class FakeTermRepository implements SessionTermRepository {
  readonly requested: SessionTermListInput[] = [];
  readonly positions = new Map<string, SessionReadingPosition>();
  readonly sorts = new Map<string, SessionTermSort>();
  constructor(private readonly values: SessionTermRow[]) {}

  async list(input: SessionTermListInput): Promise<SessionTermRow[]> {
    this.requested.push(input);
    const matches = input.query
      ? this.values.filter(row => [row.term.canonicalForm, row.surfaceForm, row.meaningInContext]
        .some(value => value?.toLowerCase().includes(input.query!.toLowerCase())))
      : this.values;
    const cursor = input.cursor;
    const after = cursor
      ? matches.filter(row => row.createdAt.getTime() < cursor.createdAt.getTime()
        || (row.createdAt.getTime() === cursor.createdAt.getTime() && row.id < cursor.id))
      : matches;
    return [...after]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, input.limit);
  }

  async count(input: { sessionId: string; query?: string | undefined }): Promise<SessionTermCounts> {
    const matches = input.query
      ? this.values.filter(row => [row.term.canonicalForm, row.surfaceForm, row.meaningInContext]
        .some(value => value?.toLowerCase().includes(input.query!.toLowerCase())))
      : this.values;
    return {
      termCount: new Set(matches.map(row => row.term.id)).size,
      encounterCount: matches.length,
      captureCount: new Set(matches.map(row => row.capture.id)).size,
    };
  }

  async getReadingPosition(input: { sessionId: string; sort: "recent" | "alpha" }): Promise<SessionReadingPosition | null> {
    return this.positions.get(`${input.sessionId}:${input.sort}`) ?? null;
  }

  async saveReadingPosition(input: { sessionId: string; sort: "recent" | "alpha"; encounterId: string }): Promise<SessionReadingPosition> {
    const position = { encounterId: input.encounterId, updatedAt: new Date("2026-10-01T00:00:00.000Z") };
    this.positions.set(`${input.sessionId}:${input.sort}`, position);
    return position;
  }

  async getSort(input: { sessionId: string }): Promise<SessionTermSort> {
    return this.sorts.get(input.sessionId) ?? "recent";
  }

  async saveSort(input: { sessionId: string; sort: SessionTermSort }): Promise<SessionTermSort> {
    this.sorts.set(input.sessionId, input.sort);
    return input.sort;
  }

  async encounterInSession(input: { sessionId: string; encounterId: string }): Promise<boolean> {
    return this.values.some(row => row.id === input.encounterId);
  }
}

const repository = new FakeTermRepository(rows);
const presignedKeys: string[] = [];
const service = new SessionTermService(
  { findById: async (id: string) => id === sessionId ? session : null },
  repository,
  { createTemporaryReadUrl: async (objectKey: string, ttlSeconds: number) => {
    presignedKeys.push(objectKey);
    return `https://storage.test/${objectKey}?ttl=${ttlSeconds}`;
  } },
  60,
  { listFramesByCaptureIds: async () => new Map() },
);
const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const app = createApp({
  config: testConfig,
  authService,
  readiness: new StaticReadinessCheck(),
  captureService: {} as never,
  captureSessionService: {} as never,
  sessionTermService: service,
});
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash("correct horse battery staple"),
  });
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }),
  });
  cookie = response.headers.get("set-cookie") ?? "";
});

describe("Session terms API", () => {
  test("requires authentication", async () => {
    const response = await app.request(`/api/v1/capture-sessions/${sessionId}/terms`);
    expect(response.status).toBe(401);
  });

  test("pages encounters with counts and presigns each capture once", async () => {
    presignedKeys.length = 0;
    const first = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?limit=2`, { headers: { cookie } });
    expect(first.status).toBe(200);
    const firstBody = await first.json() as {
      entries: Array<{ id: string; createdAt: string; capture: { id: string; imageUrl: string | null } }>;
      counts: SessionTermCounts | null;
      nextCursor: string | null;
    };
    expect(firstBody.entries.map((entry) => entry.id)).toEqual([rows[0]!.id, rows[1]!.id]);
    expect(firstBody.entries.map((entry) => entry.createdAt)).toEqual([
      "2026-09-10T12:00:00.000Z",
      "2026-09-09T12:00:00.000Z",
    ]);
    expect(firstBody.counts).toEqual({ termCount: 1, encounterCount: 3, captureCount: 2 });
    expect(firstBody.nextCursor).not.toBeNull();
    expect(presignedKeys).toEqual([captures.one.objectKey]);
    expect(firstBody.entries.every((entry) => entry.capture.imageUrl === `https://storage.test/${captures.one.objectKey}?ttl=60`)).toBe(true);

    presignedKeys.length = 0;
    const second = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(200);
    const secondBody = await second.json() as typeof firstBody;
    expect(secondBody.entries.map((entry) => entry.id)).toEqual([rows[2]!.id]);
    expect(secondBody.entries[0]!.capture.imageUrl).toBeNull();
    expect(secondBody.counts).toBeNull();
    expect(secondBody.nextCursor).toBeNull();
    expect(presignedKeys).toEqual([]);
  });

  test("forwards the search and keeps filtered counts on the first page", async () => {
    const response = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?query=%20Meaning%20for%20${rows[2]!.id}%20`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { entries: Array<{ id: string }>; counts: SessionTermCounts | null };
    expect(body.entries.map((entry) => entry.id)).toEqual([rows[2]!.id]);
    expect(body.counts).toEqual({ termCount: 1, encounterCount: 1, captureCount: 1 });
    expect(repository.requested.at(-1)?.query).toBe(`Meaning for ${rows[2]!.id}`);
  });

  test("returns 404 for an unknown Session", async () => {
    const response = await app.request(`/api/v1/capture-sessions/${crypto.randomUUID()}/terms`, { headers: { cookie } });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_SESSION_NOT_FOUND" } });
  });

  test("rejects a cursor issued for another sort", async () => {
    const first = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?limit=1`, { headers: { cookie } });
    const { nextCursor } = await first.json() as { nextCursor: string };
    const response = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?sort=alpha&limit=1&cursor=${encodeURIComponent(nextCursor)}`, { headers: { cookie } });
    expect(response.status).toBe(400);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });

  test("validates list parameters", async () => {
    const response = await app.request(`/api/v1/capture-sessions/${sessionId}/terms?limit=500&sort=sideways`, { headers: { cookie } });
    expect(response.status).toBe(400);
  });

  test("requires authentication for reading position", async () => {
    const get = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`);
    expect(get.status).toBe(401);
    const put = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sort: "recent", encounterId: rows[0]!.id }),
    });
    expect(put.status).toBe(401);
  });

  test("stores a reading position per session and sort", async () => {
    repository.positions.clear();
    const empty = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position?sort=recent`, { headers: { cookie } });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ position: null });

    const save = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "recent", encounterId: rows[1]!.id }),
    });
    expect(save.status).toBe(200);
    expect(await save.json()).toEqual({
      position: { encounterId: rows[1]!.id, updatedAt: "2026-10-01T00:00:00.000Z" },
    });

    const recent = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position?sort=recent`, { headers: { cookie } });
    expect(await recent.json()).toMatchObject({ position: { encounterId: rows[1]!.id } });
    const alpha = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position?sort=alpha`, { headers: { cookie } });
    expect(await alpha.json()).toEqual({ position: null });

    const overwrite = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "recent", encounterId: rows[0]!.id }),
    });
    expect(overwrite.status).toBe(200);
    expect(await overwrite.json()).toMatchObject({ position: { encounterId: rows[0]!.id } });
  });

  test("rejects reading positions for unknown sessions or foreign encounters", async () => {
    const unknownSession = crypto.randomUUID();
    const get = await app.request(`/api/v1/capture-sessions/${unknownSession}/terms/position`, { headers: { cookie } });
    expect(get.status).toBe(404);
    expect(await get.json()).toMatchObject({ error: { code: "CAPTURE_SESSION_NOT_FOUND" } });

    const put = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "recent", encounterId: crypto.randomUUID() }),
    });
    expect(put.status).toBe(404);
    expect(await put.json()).toMatchObject({ error: { code: "ENCOUNTER_NOT_FOUND" } });
  });

  test("validates reading position parameters", async () => {
    const badSort = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position?sort=sideways`, { headers: { cookie } });
    expect(badSort.status).toBe(400);
    const badBody = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "alpha", encounterId: "not-a-uuid" }),
    });
    expect(badBody.status).toBe(400);
  });

  test("requires authentication for terms sort", async () => {
    const get = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`);
    expect(get.status).toBe(401);
    const put = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sort: "alpha" }),
    });
    expect(put.status).toBe(401);
  });

  test("stores a Session terms sort, defaulting to recent", async () => {
    repository.sorts.clear();
    const empty = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, { headers: { cookie } });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ sort: "recent" });

    const save = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "alpha" }),
    });
    expect(save.status).toBe(200);
    expect(await save.json()).toEqual({ sort: "alpha" });

    const alpha = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, { headers: { cookie } });
    expect(await alpha.json()).toEqual({ sort: "alpha" });

    const overwrite = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "recent" }),
    });
    expect(overwrite.status).toBe(200);
    expect(await overwrite.json()).toEqual({ sort: "recent" });
    const recent = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, { headers: { cookie } });
    expect(await recent.json()).toEqual({ sort: "recent" });
  });

  test("rejects terms sort for unknown sessions and invalid bodies", async () => {
    const unknownSession = crypto.randomUUID();
    const get = await app.request(`/api/v1/capture-sessions/${unknownSession}/terms/sort`, { headers: { cookie } });
    expect(get.status).toBe(404);
    expect(await get.json()).toMatchObject({ error: { code: "CAPTURE_SESSION_NOT_FOUND" } });

    const putUnknown = await app.request(`/api/v1/capture-sessions/${unknownSession}/terms/sort`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "alpha" }),
    });
    expect(putUnknown.status).toBe(404);

    const badSort = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "sideways" }),
    });
    expect(badSort.status).toBe(400);
    const extraField = await app.request(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sort: "alpha", encounterId: rows[0]!.id }),
    });
    expect(extraField.status).toBe(400);
  });

  test("resolves encounter frames and presigns each merged frame once", async () => {
    const mergedSessionId = crypto.randomUUID();
    const mergedSession: CaptureSessionRecord = { ...session, id: mergedSessionId };
    const mergedObjectKey = "captures/test/merged.webp";
    const mergedCapture: SessionTermRow["capture"] = {
      ...captures.one,
      id: crypto.randomUUID(),
      objectKey: mergedObjectKey,
      contextText: "Bonjour first frame. Bonjour second frame.",
    };
    const primaryFrameId = crypto.randomUUID();
    const secondFrameId = crypto.randomUUID();
    const frame = (id: string, isPrimary: boolean, objectKey: string, contextText: string): CaptureFrameRecord => ({
      id,
      isPrimary,
      sourceCaptureId: id,
      objectKey,
      originalFilename: `${id}.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      mediaVersion: 1,
      subtitleStartMs: null,
      subtitleEndMs: null,
      contextText,
      sourceUrl: null,
    });
    const frames = [
      frame(primaryFrameId, true, mergedObjectKey, "Bonjour first frame"),
      frame(secondFrameId, false, "captures/test/merged-2.webp", "Bonjour second frame"),
    ];
    const secondFrameThreadItem = {
      id: crypto.randomUUID(),
      position: 2,
      text: "Bonjour second frame",
    };
    const mergedRows = [
      makeRow(crypto.randomUUID(), "2026-09-10T12:00:00.000Z", mergedCapture, { captureMediaId: secondFrameId }),
      makeRow(crypto.randomUUID(), "2026-09-09T12:00:00.000Z", mergedCapture, { captureMediaId: primaryFrameId, surfaceForm: "second" }),
      makeRow(crypto.randomUUID(), "2026-09-08T12:00:00.000Z", mergedCapture, { captureMediaId: null, surfaceForm: "bonjour", threadItem: secondFrameThreadItem }),
      makeRow(crypto.randomUUID(), "2026-09-07T12:00:00.000Z", mergedCapture, { captureMediaId: null, surfaceForm: "bonjour" }),
      makeRow(crypto.randomUUID(), "2026-09-06T12:00:00.000Z", mergedCapture, { captureMediaId: null, surfaceForm: "unknown" }),
      makeRow(crypto.randomUUID(), "2026-09-05T12:00:00.000Z", mergedCapture, { captureMediaId: null, surfaceForm: "missing", threadItem: secondFrameThreadItem }),
    ];
    const mergedKeys: string[] = [];
    const mergedService = new SessionTermService(
      { findById: async (id: string) => id === mergedSessionId ? mergedSession : null },
      new FakeTermRepository(mergedRows),
      { createTemporaryReadUrl: async (objectKey: string, ttlSeconds: number) => {
        mergedKeys.push(objectKey);
        return `https://storage.test/${objectKey}?ttl=${ttlSeconds}`;
      } },
      60,
      {
        listFramesByCaptureIds: async (captureIds: string[]) => new Map(
          captureIds.includes(mergedCapture.id) ? [[mergedCapture.id, frames]] : [],
        ),
      },
    );
    const mergedApp = createApp({
      config: testConfig,
      authService,
      readiness: new StaticReadinessCheck(),
      captureService: {} as never,
      captureSessionService: {} as never,
      sessionTermService: mergedService,
    });

    const response = await mergedApp.request(`/api/v1/capture-sessions/${mergedSessionId}/terms`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      entries: Array<{ id: string; frameId: string | null }>;
      framesByCapture: Record<string, Array<{ id: string; imageUrl: string | null; isPrimary: boolean }>>;
    };
    expect(body.entries.map((entry) => entry.frameId)).toEqual([
      secondFrameId,
      secondFrameId,
      secondFrameId,
      primaryFrameId,
      primaryFrameId,
      secondFrameId,
    ]);
    expect(body.framesByCapture[mergedCapture.id]?.map((item) => item.id)).toEqual([primaryFrameId, secondFrameId]);
    expect(body.framesByCapture[mergedCapture.id]?.map((item) => item.imageUrl)).toEqual([
      `https://storage.test/${mergedObjectKey}?ttl=60`,
      "https://storage.test/captures/test/merged-2.webp?ttl=60",
    ]);
    expect(mergedKeys).toEqual([mergedObjectKey, "captures/test/merged-2.webp"]);
  });
});

import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

const sessionId = "11111111-1111-4111-8111-111111111111";

const sessionsStub = {
  findById: async (id: string): Promise<CaptureSessionRecord | null> => id === sessionId
    ? { id: sessionId, name: "Reading", sourceType: "book", sourceTitle: "The Beautiful Person", sourceDetail: null, sourceUrl: null, encounteredAt: null, pinnedAt: null, createdAt: new Date(), updatedAt: new Date() }
    : null,
} as unknown as CaptureSessionRepository;

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, undefined, sessionsStub);
const app = createApp({ config: testConfig, authService, captureService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear();
  captures.batches.clear();
  storage.reset();
});

type BatchChunk = { id: string; position: number; textContent: string };

function chunk(textContent: string, position: number): BatchChunk {
  return { id: crypto.randomUUID(), position, textContent };
}

function batchBody(overrides: Record<string, unknown> = {}) {
  return {
    batchId: crypto.randomUUID(),
    sourceType: "book",
    sourceTitle: "The Beautiful Person",
    captureSessionId: sessionId,
    chunks: [chunk("First sentence.", 0), chunk("Second sentence.", 1), chunk("Third sentence.", 2)],
    ...overrides,
  };
}

async function createBatch(body: Record<string, unknown>) {
  return app.request("/api/v1/captures/text/batch", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("text capture batch API", () => {
  test("requires authentication", async () => {
    const response = await app.request("/api/v1/captures/text/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batchBody()),
    });
    expect(response.status).toBe(401);
  });

  test("creates ordered text captures in one batch without touching object storage", async () => {
    const body = batchBody();
    const response = await createBatch(body);
    expect(response.status).toBe(201);

    const result = await response.json() as {
      captures: Array<{ id: string; kind: string; textContent: string; captureSessionId: string | null; sourceType: string | null; sourceTitle: string | null }>;
      createdCount: number;
      duplicate: boolean;
    };

    expect(result.createdCount).toBe(3);
    expect(result.duplicate).toBe(false);
    expect(result.captures.map(capture => capture.textContent)).toEqual(["First sentence.", "Second sentence.", "Third sentence."]);
    expect(result.captures.every(capture => capture.kind === "text")).toBe(true);
    expect(result.captures.every(capture => capture.captureSessionId === sessionId)).toBe(true);
    expect(result.captures.every(capture => capture.sourceType === "book")).toBe(true);
    expect(result.captures.every(capture => capture.sourceTitle === "The Beautiful Person")).toBe(true);

    const stored = (body.chunks as BatchChunk[]).map((item) => captures.captures.get(item.id)!);
    expect(stored.map(capture => capture.uploadBatchId)).toEqual([body.batchId, body.batchId, body.batchId]);
    expect(stored.map(capture => capture.batchPosition)).toEqual([0, 1, 2]);
    expect(stored.every(capture => capture.ocrStatus === "not_applicable")).toBe(true);
    expect(storage.objects.size).toBe(0);
  });

  test("reuses the same cards when the batch is retried", async () => {
    const body = batchBody();
    const first = await createBatch(body);
    expect(first.status).toBe(201);

    const second = await createBatch(body);
    expect(second.status).toBe(200);
    const result = await second.json() as { captures: unknown[]; createdCount: number; duplicate: boolean };
    expect(result.createdCount).toBe(0);
    expect(result.duplicate).toBe(true);
    expect(result.captures).toHaveLength(3);
    expect(captures.captures.size).toBe(3);
    expect(captures.batches.size).toBe(1);
  });

  test("rejects a retry that edited a saved card", async () => {
    const body = batchBody();
    expect((await createBatch(body)).status).toBe(201);

    const edited = structuredClone(body);
    (edited.chunks as BatchChunk[])[1]!.textContent = "Edited sentence.";
    expect((await createBatch(edited)).status).toBe(409);
    expect(captures.captures.get((body.chunks as BatchChunk[])[1]!.id)?.textContent).toBe("Second sentence.");
  });

  test("rejects a retry that drops or replaces saved cards", async () => {
    const body = batchBody();
    expect((await createBatch(body)).status).toBe(201);

    const subset = { ...body, chunks: (body.chunks as BatchChunk[]).slice(0, 2) };
    expect((await createBatch(subset)).status).toBe(409);

    const replaced = { ...body, chunks: [chunk("Replacement one.", 0), chunk("Replacement two.", 1), chunk("Replacement three.", 2)] };
    expect((await createBatch(replaced)).status).toBe(409);
    expect(captures.captures.size).toBe(3);
  });

  test("keeps the reading order in the inbox", async () => {
    const created = await createBatch(batchBody());
    expect(created.status).toBe(201);

    const response = await app.request("/api/v1/captures?status=inbox&limit=20", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ textContent: string }> };
    expect(body.captures.map(capture => capture.textContent)).toEqual(["First sentence.", "Second sentence.", "Third sentence."]);
  });

  test("orders cards by position even when the request array is shuffled", async () => {
    const response = await createBatch(batchBody({
      chunks: [chunk("Third sentence.", 2), chunk("First sentence.", 0), chunk("Second sentence.", 1)],
    }));
    expect(response.status).toBe(201);

    const result = await response.json() as { captures: Array<{ textContent: string }> };
    expect(result.captures.map(capture => capture.textContent)).toEqual(["First sentence.", "Second sentence.", "Third sentence."]);
  });

  test("rejects invalid batches", async () => {
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await createBatch(batchBody({ chunks: [] }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: [{ id: ids[0], position: 0, textContent: "One." }, { id: ids[0], position: 1, textContent: "Two." }] }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: [{ id: ids[0], position: 0, textContent: "One." }, { id: ids[1], position: 0, textContent: "Two." }] }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: [{ id: ids[0], position: 200, textContent: "One." }] }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: [{ id: ids[0], position: 0, textContent: "x".repeat(10_001) }] }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: Array.from({ length: 201 }, (_, index) => ({ id: crypto.randomUUID(), position: index, textContent: "One." })) }))).status).toBe(400);
    expect((await createBatch(batchBody({ chunks: Array.from({ length: 6 }, (_, index) => ({ id: crypto.randomUUID(), position: index, textContent: "x".repeat(10_000) })) }))).status).toBe(400);
    expect((await createBatch(batchBody({ sourceUrl: "not-a-url" }))).status).toBe(400);
  });

  test("rejects an unknown session", async () => {
    expect((await createBatch(batchBody({ captureSessionId: crypto.randomUUID() }))).status).toBe(404);
  });
});

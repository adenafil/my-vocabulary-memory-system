import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { CaptureSessionInput, CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import { CaptureSessionService } from "../../src/modules/capture-sessions/capture-session.service";
import { createApp } from "../../src/app";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

class FakeSessions implements CaptureSessionRepository {
  sessions = new Map<string, CaptureSessionRecord>(); batches = new Map<string, { id: string; captureSessionId: string | null; expectedCount: number }>();
  async create(input: CaptureSessionInput & { id: string }) { const now = new Date(); const value = { ...input, createdAt: now, updatedAt: now }; this.sessions.set(input.id, value); return value; }
  async list() { return [...this.sessions.values()].map(session => ({ ...session, captureCount: 0, inboxCount: 0, inProgressCount: 0, curatedCount: 0, archivedCount: 0 })); }
  async findById(id: string) { return this.sessions.get(id) ?? null; }
  async update(id: string, input: Partial<CaptureSessionInput>) { const current = this.sessions.get(id); if (!current) return null; const value = { ...current, ...input, updatedAt: new Date() }; this.sessions.set(id, value); return value; }
  async createUploadBatch(input: { id: string; captureSessionId: string | null; expectedCount: number }) { this.batches.set(input.id, input); }
  async findUploadBatch(id: string) { return this.batches.get(id) ?? null; }
  async delete(id: string) { return this.sessions.delete(id) ? [] : null; }
}

const sessions = new FakeSessions(); const captures = new FakeCaptureRepository(); const storage = new FakeObjectStorage(); const authRepository = new FakeAuthRepository(); const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS); let cookie = "";
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, undefined, sessions);
const sessionService = new CaptureSessionService(sessions, captures, storage);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), captureService, captureSessionService: sessionService });

beforeAll(async () => { authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple") }); const response = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) }); cookie = response.headers.get("set-cookie") ?? ""; });

beforeEach(() => { sessions.sessions.clear(); sessions.batches.clear(); captures.captures.clear(); storage.reset(); });

describe("Capture Session API", () => {
  test("creates an entirely optional Session", async () => {
    const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    expect(response.status).toBe(201); expect((await response.json() as { session: { name: null } }).session.name).toBeNull();
  });
  test("reverses session capture order for newest sort", async () => {
    const created = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    const { session } = await created.json() as { session: { id: string } };
    const older = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "older", objectKey: null, thumbnailObjectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    const newer = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "newer", objectKey: null, thumbnailObjectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    captures.captures.set(older.id, { ...captures.captures.get(older.id)!, uploadedAt: new Date("2026-09-18T00:00:00Z"), updatedAt: new Date("2026-09-18T00:00:00Z") });
    captures.captures.set(newer.id, { ...captures.captures.get(newer.id)!, uploadedAt: new Date("2026-09-19T00:00:00Z"), updatedAt: new Date("2026-09-19T00:00:00Z") });

    const forward = await app.request(`/api/v1/capture-sessions/${session.id}/captures?limit=10`, { headers: { cookie } });
    const forwardBody = await forward.json() as { captures: Array<{ id: string }> };
    expect(forwardBody.captures.map(capture => capture.id)).toEqual([older.id, newer.id]);

    const backward = await app.request(`/api/v1/capture-sessions/${session.id}/captures?limit=10&sort=newest`, { headers: { cookie } });
    const backwardBody = await backward.json() as { captures: Array<{ id: string }> };
    expect(backwardBody.captures.map(capture => capture.id)).toEqual([newer.id, older.id]);
  });
  test("enforces the 200-file manifest limit", async () => {
    const response = await app.request("/api/v1/capture-upload-batches", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ expectedCount: 201 }) });
    expect(response.status).toBe(400);
  });
});

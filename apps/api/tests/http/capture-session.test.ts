import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { SessionListCursor } from "../../src/modules/capture-sessions/capture-session-cursor";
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
  lastDeleteDisposition: "detach" | "delete" | null = null;
  async create(input: CaptureSessionInput & { id: string }) { const now = new Date(); const value = { ...input, pinnedAt: null, createdAt: now, updatedAt: now }; this.sessions.set(input.id, value); return value; }
  async list(input: { limit: number; cursor?: SessionListCursor }) {
    const rows = [...this.sessions.values()]
      .map(session => ({ ...session, captureCount: 0, inboxCount: 0, inProgressCount: 0, curatedCount: 0, archivedCount: 0 }))
      .sort((a, b) => {
        const aPinned = a.pinnedAt?.getTime() ?? null;
        const bPinned = b.pinnedAt?.getTime() ?? null;
        if (aPinned !== bPinned) {
          if (aPinned === null) return 1;
          if (bPinned === null) return -1;
          return bPinned - aPinned;
        }
        return b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1);
      });
    const afterCursor = input.cursor
      ? rows.filter(row => {
        const rowPinned = row.pinnedAt?.getTime() ?? null;
        const cursorPinned = input.cursor!.pinnedAt?.getTime() ?? null;
        if (rowPinned !== cursorPinned) {
          if (cursorPinned === null) return false;
          if (rowPinned === null) return true;
          return rowPinned < cursorPinned;
        }
        return row.updatedAt.getTime() < input.cursor!.updatedAt.getTime() || (row.updatedAt.getTime() === input.cursor!.updatedAt.getTime() && row.id < input.cursor!.id);
      })
      : rows;
    return { sessions: afterCursor.slice(0, input.limit), hasMore: afterCursor.length > input.limit };
  }
  async search(query: string, limit: number) {
    const normalized = query.toLocaleLowerCase("en-US");
    return [...this.sessions.values()]
      .filter(session => [session.name, session.sourceTitle, session.sourceType, session.sourceDetail]
        .some(value => value?.toLocaleLowerCase("en-US").includes(normalized)))
      .map(session => ({ ...session, captureCount: 0, inboxCount: 0, inProgressCount: 0, curatedCount: 0, archivedCount: 0 }))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1))
      .slice(0, limit);
  }
  async findById(id: string) { return this.sessions.get(id) ?? null; }
  async update(id: string, input: Partial<CaptureSessionInput>) { const current = this.sessions.get(id); if (!current) return null; const value = { ...current, ...input, updatedAt: new Date() }; this.sessions.set(id, value); return value; }
  async setPinned(id: string, pinnedAt: Date | null) { const current = this.sessions.get(id); if (!current) return null; const value = { ...current, pinnedAt }; this.sessions.set(id, value); return value; }
  async createUploadBatch(input: { id: string; captureSessionId: string | null; expectedCount: number }) { this.batches.set(input.id, input); }
  async findUploadBatch(id: string) { return this.batches.get(id) ?? null; }
  async delete(id: string, disposition: "detach" | "delete") { return this.deleteMany([id], disposition); }
  async deleteMany(ids: string[], disposition: "detach" | "delete") {
    if (ids.some(id => !this.sessions.has(id))) return null;
    this.lastDeleteDisposition = disposition;
    for (const id of ids) this.sessions.delete(id);
    return [];
  }
}

const sessions = new FakeSessions(); const captures = new FakeCaptureRepository(); const storage = new FakeObjectStorage(); const authRepository = new FakeAuthRepository(); const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS); let cookie = "";
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, undefined, sessions);
const sessionService = new CaptureSessionService(sessions, captures, storage);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), captureService, captureSessionService: sessionService });

beforeAll(async () => { authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple") }); const response = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) }); cookie = response.headers.get("set-cookie") ?? ""; });

beforeEach(() => { sessions.sessions.clear(); sessions.batches.clear(); sessions.lastDeleteDisposition = null; captures.captures.clear(); storage.reset(); });

describe("Capture Session API", () => {
  test("creates an entirely optional Session", async () => {
    const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    expect(response.status).toBe(201); expect((await response.json() as { session: { name: null } }).session.name).toBeNull();
  });
  test("reverses session capture order for newest sort", async () => {
    const created = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    const { session } = await created.json() as { session: { id: string } };
    const older = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "older", objectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    const newer = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "newer", objectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    captures.captures.set(older.id, { ...captures.captures.get(older.id)!, uploadedAt: new Date("2026-09-18T00:00:00Z"), updatedAt: new Date("2026-09-18T00:00:00Z") });
    captures.captures.set(newer.id, { ...captures.captures.get(newer.id)!, uploadedAt: new Date("2026-09-19T00:00:00Z"), updatedAt: new Date("2026-09-19T00:00:00Z") });

    const forward = await app.request(`/api/v1/capture-sessions/${session.id}/captures?limit=10`, { headers: { cookie } });
    const forwardBody = await forward.json() as { captures: Array<{ id: string }> };
    expect(forwardBody.captures.map(capture => capture.id)).toEqual([older.id, newer.id]);

    const backward = await app.request(`/api/v1/capture-sessions/${session.id}/captures?limit=10&sort=newest`, { headers: { cookie } });
    const backwardBody = await backward.json() as { captures: Array<{ id: string }> };
    expect(backwardBody.captures.map(capture => capture.id)).toEqual([newer.id, older.id]);
  });
  test("searches context and text-capture passages inside a Session and reports filtered counts", async () => {
    const created = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name: "Fancy lines" }) });
    const { session } = await created.json() as { session: { id: string } };
    const inside = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "Inside text", objectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    const insideText = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "Fancy chatty from a pasted passage", objectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: session.id });
    const outside = await captures.create({ id: crypto.randomUUID(), kind: "text", textContent: "Fancy chatty outside", objectKey: null, originalFilename: null, mimeType: null, byteSize: null, width: null, height: null, contentHash: null, captureSessionId: null });
    captures.captures.set(inside.id, { ...captures.captures.get(inside.id)!, contextText: "Well, Miss Fancy School, not very chatty today?", uploadedAt: new Date("2026-09-18T00:00:00Z") });
    captures.captures.set(insideText.id, { ...captures.captures.get(insideText.id)!, uploadedAt: new Date("2026-09-19T00:00:00Z") });
    captures.captures.set(outside.id, { ...captures.captures.get(outside.id)!, contextText: "Fancy school, but outside this Session.", uploadedAt: new Date("2026-09-20T00:00:00Z") });

    const search = await app.request(`/api/v1/capture-sessions/${session.id}/captures?query=${encodeURIComponent("fancy chatty")}`, { headers: { cookie } });
    expect(search.status).toBe(200);
    expect((await search.json() as { captures: Array<{ id: string }> }).captures.map(capture => capture.id)).toEqual([inside.id, insideText.id]);

    const counts = await app.request(`/api/v1/captures/counts?captureSessionId=${session.id}&query=${encodeURIComponent("fancy")}`, { headers: { cookie } });
    expect(counts.status).toBe(200);
    expect(await counts.json()).toMatchObject({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } });
  });
  test("enforces the 200-file manifest limit", async () => {
    const response = await app.request("/api/v1/capture-upload-batches", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ expectedCount: 201 }) });
    expect(response.status).toBe(400);
  });
  test("pages sessions newest-updated first with a stable cursor", async () => {
    const created = await Promise.all(["oldest", "middle", "newest"].map(async name => {
      const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name }) });
      return (await response.json() as { session: { id: string } }).session;
    }));
    const base = Date.now();
    created.forEach((entry, index) => {
      sessions.sessions.set(entry.id, { ...sessions.sessions.get(entry.id)!, updatedAt: new Date(base + index * 1_000) });
    });

    const first = await app.request("/api/v1/capture-sessions?limit=2", { headers: { cookie } });
    const firstBody = await first.json() as { sessions: Array<{ id: string }>; nextCursor: string | null };
    expect(firstBody.sessions.map(session => session.id)).toEqual([created[2]!.id, created[1]!.id]);
    expect(firstBody.nextCursor).not.toBeNull();

    const second = await app.request(`/api/v1/capture-sessions?limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    const secondBody = await second.json() as { sessions: Array<{ id: string }>; nextCursor: string | null };
    expect(secondBody.sessions.map(session => session.id)).toEqual([created[0]!.id]);
    expect(secondBody.nextCursor).toBeNull();
  });
  test("pins a session above newer updates and unpins it", async () => {
    const create = async (name: string) => {
      const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name }) });
      return (await response.json() as { session: { id: string } }).session;
    };
    const book = await create("Daily book");
    const fresh = await create("Fresh session");
    const base = Date.now();
    sessions.sessions.set(book.id, { ...sessions.sessions.get(book.id)!, updatedAt: new Date(base) });
    sessions.sessions.set(fresh.id, { ...sessions.sessions.get(fresh.id)!, updatedAt: new Date(base + 1_000) });

    const pin = await app.request(`/api/v1/capture-sessions/${book.id}/pin`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ pinned: true }) });
    expect(pin.status).toBe(200);
    expect((await pin.json() as { session: { pinnedAt: string | null } }).session.pinnedAt).not.toBeNull();

    const pinnedList = await app.request("/api/v1/capture-sessions?limit=10", { headers: { cookie } });
    expect((await pinnedList.json() as { sessions: Array<{ id: string }> }).sessions.map(session => session.id)).toEqual([book.id, fresh.id]);

    const unpin = await app.request(`/api/v1/capture-sessions/${book.id}/pin`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ pinned: false }) });
    expect(unpin.status).toBe(200);
    const unpinnedList = await app.request("/api/v1/capture-sessions?limit=10", { headers: { cookie } });
    expect((await unpinnedList.json() as { sessions: Array<{ id: string }> }).sessions.map(session => session.id)).toEqual([fresh.id, book.id]);
  });
  test("rejects invalid pin payloads and missing sessions", async () => {
    const missing = await app.request(`/api/v1/capture-sessions/${crypto.randomUUID()}/pin`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ pinned: true }) });
    expect(missing.status).toBe(404);

    const invalid = await app.request("/api/v1/capture-sessions/not-a-uuid/pin", { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ pinned: "yes" }) });
    expect(invalid.status).toBe(400);
  });
  test("searches sessions by name and source metadata without paging", async () => {
    const create = async (body: Record<string, string>) => {
      const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
      return (await response.json() as { session: { id: string } }).session;
    };
    const shamelessOne = await create({ name: "Shameless · S01E02", sourceType: "Series", sourceTitle: "Shameless" });
    const shamelessTwo = await create({ name: "Shameless · S01E03", sourceType: "Series", sourceTitle: "Shameless" });
    await create({ name: "Reading notes", sourceType: "Book", sourceTitle: "Atomic Habits" });

    const byName = await app.request("/api/v1/capture-sessions?query=shameless&limit=10", { headers: { cookie } });
    expect(byName.status).toBe(200);
    const byNameBody = await byName.json() as { sessions: Array<{ id: string }>; nextCursor: string | null };
    expect(byNameBody.nextCursor).toBeNull();
    expect(byNameBody.sessions.map(session => session.id).sort()).toEqual([shamelessOne.id, shamelessTwo.id].sort());

    const bySource = await app.request("/api/v1/capture-sessions?query=habit", { headers: { cookie } });
    const bySourceBody = await bySource.json() as { sessions: Array<{ id: string; sourceTitle: string }> };
    expect(bySourceBody.sessions).toHaveLength(1);
    expect(bySourceBody.sessions[0]!.sourceTitle).toBe("Atomic Habits");

    const noMatch = await app.request("/api/v1/capture-sessions?query=does-not-exist", { headers: { cookie } });
    expect((await noMatch.json() as { sessions: unknown[] }).sessions).toEqual([]);
  });
  test("bulk deletes several sessions with either capture disposition", async () => {
    const create = async (name: string) => {
      const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name }) });
      return (await response.json() as { session: { id: string } }).session;
    };
    const first = await create("First session");
    const second = await create("Second session");

    const detach = await app.request("/api/v1/capture-sessions/bulk-delete", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sessionIds: [first.id, second.id, first.id], captureDisposition: "detach" }),
    });
    expect(detach.status).toBe(200);
    expect(await detach.json()).toEqual({ deletedCount: 2 });
    expect(sessions.lastDeleteDisposition).toBe("detach");
    expect(sessions.sessions.size).toBe(0);

    const third = await create("Third session");
    const remove = await app.request("/api/v1/capture-sessions/bulk-delete", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sessionIds: [third.id], captureDisposition: "delete" }),
    });
    expect(remove.status).toBe(200);
    expect(await remove.json()).toEqual({ deletedCount: 1 });
    expect(sessions.lastDeleteDisposition).toBe("delete");
    expect(sessions.sessions.size).toBe(0);
  });
  test("rejects invalid bulk deletes and leaves every session when one is missing", async () => {
    const unauthorized = await app.request("/api/v1/capture-sessions/bulk-delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionIds: [crypto.randomUUID()], captureDisposition: "detach" }),
    });
    expect(unauthorized.status).toBe(401);

    const invalidBodies = [
      { sessionIds: [], captureDisposition: "detach" },
      { sessionIds: ["not-a-uuid"], captureDisposition: "detach" },
      { sessionIds: [crypto.randomUUID()], captureDisposition: "keep" },
      { sessionIds: Array.from({ length: 201 }, () => crypto.randomUUID()), captureDisposition: "detach" },
    ];
    for (const body of invalidBodies) {
      const invalid = await app.request("/api/v1/capture-sessions/bulk-delete", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(invalid.status).toBe(400);
    }

    const create = async (name: string) => {
      const response = await app.request("/api/v1/capture-sessions", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name }) });
      return (await response.json() as { session: { id: string } }).session;
    };
    const kept = await create("Kept session");
    const missing = await app.request("/api/v1/capture-sessions/bulk-delete", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ sessionIds: [kept.id, crypto.randomUUID()], captureDisposition: "delete" }),
    });
    expect(missing.status).toBe(404);
    expect((await missing.json() as { error: { code: string } }).error.code).toBe("CAPTURE_SESSION_NOT_FOUND");
    expect(sessions.sessions.has(kept.id)).toBe(true);
    expect(sessions.lastDeleteDisposition).toBeNull();
  });
  test("rejects invalid session cursors and oversized limits", async () => {
    const invalidCursor = await app.request("/api/v1/capture-sessions?cursor=not-a-cursor", { headers: { cookie } });
    expect(invalidCursor.status).toBe(400);
    expect((await invalidCursor.json() as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");

    const oversized = await app.request("/api/v1/capture-sessions?limit=51", { headers: { cookie } });
    expect(oversized.status).toBe(400);
  });
});

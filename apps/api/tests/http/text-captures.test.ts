import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { SearchService } from "../../src/modules/search/search.service";
import type { SearchHit, SearchRepository } from "../../src/modules/search/search.repository";
import type { CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import type { TermRecord } from "../../src/modules/terms/term.repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

const sessionId = "11111111-1111-4111-8111-111111111111";

class FakeSearchRepository implements SearchRepository {
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async search(query: string, limit: number): Promise<SearchHit[]> {
    const needle = query.trim().toLowerCase();
    const hits: SearchHit[] = [];
    for (const encounter of this.encounters.encounters.values()) {
      const term = this.terms.terms.get(encounter.termId)!;
      const capture = this.captures.captures.get(encounter.captureId)!;
      const threadItem = encounter.threadItemId
        ? (this.captures.threadItems.get(encounter.captureId) ?? []).find(item => item.id === encounter.threadItemId) ?? null
        : null;
      const haystacks = [term.canonicalForm, term.normalizedForm, encounter.surfaceForm, encounter.meaningInContext, encounter.note, capture.textContent, capture.contextText, capture.translation, capture.personalNote, threadItem?.text, threadItem?.translation];
      if (haystacks.some(field => field?.toLowerCase().includes(needle))) {
        hits.push({
          encounter,
          term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech },
          capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceTitle: capture.sourceTitle, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt },
          threadItem: threadItem ? { id: threadItem.id, position: threadItem.position, text: threadItem.text } : null,
        });
      }
    }
    return hits.sort((a, b) => b.encounter.createdAt.getTime() - a.encounter.createdAt.getTime()).slice(0, limit);
  }
}

const sessionsStub = {
  findById: async (id: string): Promise<CaptureSessionRecord | null> => id === sessionId
    ? { id: sessionId, name: "Matchday", sourceType: "article", sourceTitle: "Football news", sourceDetail: null, sourceUrl: null, encounteredAt: null, pinnedAt: null, createdAt: new Date(), updatedAt: new Date() }
    : null,
} as unknown as CaptureSessionRepository;

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
terms.linkedEncounters = encounters;
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters, sessionsStub);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const encounterService = new EncounterService(encounters, captures, terms);
const searchService = new SearchService(new FakeSearchRepository(terms, encounters, captures), captures);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, searchService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";

const headline = "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); storage.reset();
});

async function createText(body: Record<string, unknown>) {
  return app.request("/api/v1/captures/text", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("text capture API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/captures/text", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ textContent: headline }) })).status).toBe(401);
  });

  test("creates a text capture without touching object storage", async () => {
    const response = await createText({ textContent: headline, sourceType: "article", sourceTitle: "Football news", sourceUrl: "https://example.com/match" });
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: Record<string, unknown> };
    expect(body.capture).toMatchObject({
      kind: "text",
      textContent: headline,
      status: "inbox",
      sourceType: "article",
      sourceTitle: "Football news",
      sourceUrl: "https://example.com/match",
      imageUrl: null,
      mimeType: null,
    });
    expect(body.capture).not.toHaveProperty("objectKey");
    expect(storage.objects.size).toBe(0);
  });

  test("rejects empty text, bad URLs, and unknown sessions", async () => {
    expect((await createText({ textContent: "   " })).status).toBe(400);
    expect((await createText({})).status).toBe(400);
    expect((await createText({ textContent: headline, sourceUrl: "not-a-url" })).status).toBe(400);
    expect((await createText({ textContent: headline, captureSessionId: crypto.randomUUID() })).status).toBe(404);
  });

  test("creates a text capture directly inside a session", async () => {
    const response = await createText({ textContent: headline, captureSessionId: sessionId });
    expect(response.status).toBe(201);
    const body = await response.json() as { capture: { id: string; captureSessionId: string | null } };
    expect(body.capture.captureSessionId).toBe(sessionId);
    const stored = captures.captures.get(body.capture.id)!;
    expect(stored.kind).toBe("text");
  });

  test("reuses the same capture for a repeated share idempotency key", async () => {
    const clientRequestId = crypto.randomUUID();
    const first = await createText({ textContent: headline, sourceTitle: "Football news", sourceUrl: "https://example.com/match", clientRequestId });
    expect(first.status).toBe(201);
    const firstBody = await first.json() as { capture: { id: string }; duplicate?: boolean };
    expect(firstBody.capture.id).toBe(clientRequestId);
    expect(firstBody.duplicate ?? false).toBe(false);

    const second = await createText({ textContent: headline, sourceTitle: "Football news", sourceUrl: "https://example.com/match", clientRequestId });
    expect(second.status).toBe(200);
    const secondBody = await second.json() as { capture: { id: string }; duplicate?: boolean };
    expect(secondBody.capture.id).toBe(clientRequestId);
    expect(secondBody.duplicate).toBe(true);
    expect(captures.captures.size).toBe(1);
  });

  test("lists image and text captures together with their kinds", async () => {
    await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
    storage.objects.set("display.webp", { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    await createText({ textContent: headline });
    const response = await app.request("/api/v1/captures?status=inbox&limit=20", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ kind: string; textContent: string | null; imageUrl: string | null }> };
    expect(body.captures).toHaveLength(2);
    const text = body.captures.find(capture => capture.kind === "text")!;
    expect(text.textContent).toBe(headline);
    expect(text.imageUrl).toBeNull();
    expect(body.captures.find(capture => capture.kind === "image")?.textContent).toBeNull();
  });

  test("exposes text content on the detail view without an image URL", async () => {
    const created = await createText({ textContent: headline });
    const { capture } = await created.json() as { capture: { id: string } };
    const response = await app.request(`/api/v1/captures/${capture.id}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { capture: { kind: string; textContent: string; imageUrl: string | null } };
    expect(body.capture).toMatchObject({ kind: "text", textContent: headline, imageUrl: null });
  });

  test("edits text content but never clears it or moves it onto images", async () => {
    const created = await createText({ textContent: headline });
    const { capture } = await created.json() as { capture: { id: string } };
    const edited = await app.request(`/api/v1/captures/${capture.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ textContent: "Updated headline" }) });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({ capture: { textContent: "Updated headline", status: "in_progress" } });
    expect((await app.request(`/api/v1/captures/${capture.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ textContent: null }) })).status).toBe(400);

    const image = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
    expect((await app.request(`/api/v1/captures/${image.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ textContent: headline }) })).status).toBe(400);
  });

  test("deletes a text capture without storage jobs", async () => {
    const created = await createText({ textContent: headline });
    const { capture } = await created.json() as { capture: { id: string } };
    expect((await app.request(`/api/v1/captures/${capture.id}`, { method: "DELETE", headers: { cookie } })).status).toBe(204);
    expect(captures.captures.has(capture.id)).toBe(false);
    expect(storage.objects.size).toBe(0);
  });

  test("links terms to text captures and replays them on the timeline", async () => {
    const created = await createText({ textContent: headline });
    const { capture } = await created.json() as { capture: { id: string } };
    const termResponse = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "hat-trick", partOfSpeech: "noun" }) });
    const { term } = await termResponse.json() as { term: TermRecord };
    expect((await app.request(`/api/v1/captures/${capture.id}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id, surfaceForm: "hat-trick" }) })).status).toBe(201);

    const timeline = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(timeline.status).toBe(200);
    const body = await timeline.json() as { encounters: Array<{ capture: { kind: string; textContent: string; imageUrl: string | null } }> };
    expect(body.encounters).toHaveLength(1);
    expect(body.encounters[0]?.capture).toMatchObject({ kind: "text", textContent: headline, imageUrl: null });
  });

  test("finds encounters through their text content", async () => {
    const created = await createText({ textContent: headline });
    const { capture } = await created.json() as { capture: { id: string } };
    const termResponse = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "extravaganza", partOfSpeech: "noun" }) });
    const { term } = await termResponse.json() as { term: TermRecord };
    await app.request(`/api/v1/captures/${capture.id}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id }) });

    const response = await app.request("/api/v1/search?query=extravaganza", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { encounters: Array<{ capture: { kind: string; textContent: string } }> };
    expect(body.encounters).toHaveLength(1);
    expect(body.encounters[0]?.capture).toMatchObject({ kind: "text", textContent: headline });
  });
});

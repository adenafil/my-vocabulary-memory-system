import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import type { EncounterRecord, EncounterRepository, EncounterSortOrder, EncounterWithCapture, EncounterWithTerm, NewEncounter, UpdateEncounter } from "../../src/modules/encounters/encounter.repository";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { SearchService } from "../../src/modules/search/search.service";
import type { SearchHit, SearchRepository } from "../../src/modules/search/search.repository";
import type { CaptureSessionRecord, CaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import type { NewTerm, TermRecord, TermRepository } from "../../src/modules/terms/term.repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

const sessionId = "11111111-1111-4111-8111-111111111111";

class FakeTermRepository implements TermRepository {
  terms = new Map<string, TermRecord>();
  async create(input: NewTerm) { const record = { ...input, partOfSpeech: input.partOfSpeech ?? "", generalNote: input.generalNote ?? null, createdAt: new Date(), updatedAt: new Date() } as TermRecord; this.terms.set(record.id, record); return record; }
  async findById(id: string) { return this.terms.get(id) ?? null; }
  async findByNormalizedFormAndPos(form: string, partOfSpeech: string) { return [...this.terms.values()].find(term => term.normalizedForm === form && term.partOfSpeech === partOfSpeech) ?? null; }
  async update(id: string, input: Partial<TermRecord>) { const current = this.terms.get(id); if (!current) return null; const updated = { ...current, ...input, updatedAt: new Date() }; this.terms.set(id, updated); return updated; }
  async search(query: string, limit: number) { return [...this.terms.values()].filter(term => term.normalizedForm.includes(query)).slice(0, limit); }
}

class FakeEncounterRepository implements EncounterRepository {
  encounters = new Map<string, EncounterRecord>();
  constructor(private terms: FakeTermRepository, private captures: FakeCaptureRepository) {}
  async create(input: NewEncounter) { const record = { ...input, surfaceForm: input.surfaceForm ?? null, meaningInContext: input.meaningInContext ?? null, recognition: input.recognition ?? null, note: input.note ?? null, createdAt: new Date(), updatedAt: new Date() } as EncounterRecord; this.encounters.set(record.id, record); return record; }
  async update(id: string, input: UpdateEncounter) { const current = this.encounters.get(id); if (!current) return null; const updated = { ...current, ...input, updatedAt: new Date() }; this.encounters.set(id, updated); return updated; }
  async delete(id: string) { return this.encounters.delete(id); }
  async listByCapture(captureId: string): Promise<EncounterWithTerm[]> { return [...this.encounters.values()].filter(e => e.captureId === captureId).map(e => { const term = this.terms.terms.get(e.termId)!; return { ...e, term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech } }; }); }
  async listByTerm(termId: string, order: EncounterSortOrder = "asc"): Promise<EncounterWithCapture[]> {
    const rows = [...this.encounters.values()].filter(e => e.termId === termId).map(e => {
      const capture = this.captures.captures.get(e.captureId)!;
      return { ...e, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, thumbnailObjectKey: capture.thumbnailObjectKey, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, sourceUrl: capture.sourceUrl, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt, curatedAt: capture.curatedAt } };
    });
    rows.sort((a, b) => order === "desc" ? b.createdAt.getTime() - a.createdAt.getTime() : a.createdAt.getTime() - b.createdAt.getTime());
    return rows;
  }
}

class FakeSearchRepository implements SearchRepository {
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async search(query: string, limit: number): Promise<SearchHit[]> {
    const needle = query.trim().toLowerCase();
    const hits: SearchHit[] = [];
    for (const encounter of this.encounters.encounters.values()) {
      const term = this.terms.terms.get(encounter.termId)!;
      const capture = this.captures.captures.get(encounter.captureId)!;
      const haystacks = [term.canonicalForm, term.normalizedForm, encounter.surfaceForm, encounter.meaningInContext, encounter.note, capture.textContent, capture.contextText, capture.translation, capture.personalNote];
      if (haystacks.some(field => field?.toLowerCase().includes(needle))) {
        hits.push({
          encounter,
          term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech },
          capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, thumbnailObjectKey: capture.thumbnailObjectKey, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceTitle: capture.sourceTitle, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt },
        });
      }
    }
    return hits.sort((a, b) => b.encounter.createdAt.getTime() - a.encounter.createdAt.getTime()).slice(0, limit);
  }
}

const sessionsStub = {
  findById: async (id: string): Promise<CaptureSessionRecord | null> => id === sessionId
    ? { id: sessionId, name: "Matchday", sourceType: "article", sourceTitle: "Football news", sourceDetail: null, sourceUrl: null, encounteredAt: null, createdAt: new Date(), updatedAt: new Date() }
    : null,
} as unknown as CaptureSessionRepository;

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters, sessionsStub);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const encounterService = new EncounterService(encounters, captures, terms);
const searchService = new SearchService(new FakeSearchRepository(terms, encounters, captures), storage, 60);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, searchService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";

const headline = "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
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
      thumbnailUrl: null,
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

  test("lists image and text captures together with their kinds", async () => {
    await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", thumbnailObjectKey: "thumb.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
    storage.objects.set("display.webp", { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    storage.objects.set("thumb.webp", { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    await createText({ textContent: headline });
    const response = await app.request("/api/v1/captures?status=inbox&limit=20", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { captures: Array<{ kind: string; textContent: string | null; thumbnailUrl: string | null }> };
    expect(body.captures).toHaveLength(2);
    const text = body.captures.find(capture => capture.kind === "text")!;
    expect(text.textContent).toBe(headline);
    expect(text.thumbnailUrl).toBeNull();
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

    const image = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", thumbnailObjectKey: "thumb.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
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
    const body = await timeline.json() as { encounters: Array<{ capture: { kind: string; textContent: string; imageUrl: string | null; thumbnailUrl: string | null } }> };
    expect(body.encounters).toHaveLength(1);
    expect(body.encounters[0]?.capture).toMatchObject({ kind: "text", textContent: headline, imageUrl: null, thumbnailUrl: null });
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

import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import type { EncounterRecord, EncounterRepository, EncounterSortOrder, EncounterWithCapture, EncounterWithTerm, NewEncounter, UpdateEncounter } from "../../src/modules/encounters/encounter.repository";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { NewTerm, TermRecord, TermRepository } from "../../src/modules/terms/term.repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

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

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const encounterService = new EncounterService(encounters, captures, terms);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";
let captureId = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(async () => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); storage.reset();
  const created = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", thumbnailObjectKey: "thumb.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
  captureId = created.id;
  if (created.objectKey) storage.objects.set(created.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
});

describe("curation API", () => {
  test("partially updates a capture and clears explicitly nullable fields", async () => {
    const first = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status: "in_progress", contextText: "A useful sentence" }) });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ capture: { status: "in_progress", contextText: "A useful sentence", translation: null } });
    const second = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: null }) });
    expect(await second.json()).toMatchObject({ capture: { status: "in_progress", contextText: null } });
  });

  test("moves an inbox capture to in progress on the first field edit", async () => {
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: "A useful sentence" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ capture: { status: "in_progress", contextText: "A useful sentence" } });
  });

  test("respects an explicit status instead of auto-promoting", async () => {
    const archived = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status: "archived", personalNote: "Not now" }) });
    expect(await archived.json()).toMatchObject({ capture: { status: "archived" } });
  });

  test("keeps curated and archived captures on field edits", async () => {
    for (const status of ["curated", "archived"] as const) {
      await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status }) });
      const edited = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ translation: "A translation" }) });
      expect(await edited.json()).toMatchObject({ capture: { status, translation: "A translation" } });
    }
  });

  test("moves an inbox capture to in progress when linking a term", async () => {
    const created = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "link test", partOfSpeech: "noun" }) });
    const { term } = await created.json() as { term: TermRecord };
    const linked = await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id }) });
    expect(linked.status).toBe(201);
    const detail = await app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
    expect(await detail.json()).toMatchObject({ capture: { status: "in_progress" } });
  });
  test("creates one normalized term and links an encounter with nullable recognition", async () => {
    const created = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "  Shell   Out ", partOfSpeech: "phrasal verb" }) });
    expect(created.status).toBe(201);
    const { term } = await created.json() as { term: TermRecord };
    expect(term.normalizedForm).toBe("shell out");
    const duplicate = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "SHELL OUT", partOfSpeech: "phrasal verb" }) });
    expect(duplicate.status).toBe(409);
    const linked = await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id, surfaceForm: "shelled out", recognition: null }) });
    expect(linked.status).toBe(201);
    const detail = await app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
    expect(await detail.json()).toMatchObject({ capture: { encounters: [{ recognition: null, surfaceForm: "shelled out", term: { canonicalForm: "Shell   Out" } }] } });
  });

  test("allows the same spelling as separate terms per part of speech", async () => {
    const noun = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "noun" }) });
    expect(noun.status).toBe(201);
    const adjective = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "Light", partOfSpeech: "adjective" }) });
    expect(adjective.status).toBe(201);
    const { term } = await adjective.json() as { term: TermRecord };
    expect(term.normalizedForm).toBe("light");
    expect(term.partOfSpeech).toBe("adjective");
  });

  test("updates a term and rejects a move onto an existing form and part of speech", async () => {
    const noun = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "noun" }) })).json() as { term: TermRecord };
    const adjective = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "adjective" }) })).json() as { term: TermRecord };
    const renamed = await app.request(`/api/v1/terms/${noun.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ generalNote: "Not heavy." }) });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ term: { generalNote: "Not heavy." } });
    const clash = await app.request(`/api/v1/terms/${noun.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ partOfSpeech: "adjective" }) });
    expect(clash.status).toBe(409);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ generalNote: "Missing." }) })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${adjective.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({}) })).status).toBe(400);
  });
});

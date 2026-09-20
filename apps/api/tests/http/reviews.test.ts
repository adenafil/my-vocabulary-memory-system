import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { NewTermReview, TermReviewRecord } from "../../src/db/schema";
import type { NextReviewCandidate, ReviewRepository, ReviewWithContext } from "../../src/modules/reviews/review.repository";
import { ReviewService } from "../../src/modules/reviews/review.service";
import type { EncounterRecord, EncounterRepository, EncounterWithCapture, EncounterWithTerm, NewEncounter, UpdateEncounter } from "../../src/modules/encounters/encounter.repository";
import type { NewTerm, TermRecord, TermRepository } from "../../src/modules/terms/term.repository";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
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
  async listByTerm(termId: string): Promise<EncounterWithCapture[]> {
    return [...this.encounters.values()].filter(e => e.termId === termId).map(e => {
      const capture = this.captures.captures.get(e.captureId)!;
      return { ...e, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, thumbnailObjectKey: capture.thumbnailObjectKey, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, sourceUrl: capture.sourceUrl, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt, curatedAt: capture.curatedAt } };
    });
  }
}

class FakeReviewRepository implements ReviewRepository {
  reviews: TermReviewRecord[] = [];
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async create(input: NewTermReview) { const record = { ...input, encounterId: input.encounterId ?? null, note: input.note ?? null, createdAt: new Date() } as TermReviewRecord; this.reviews.push(record); return record; }
  async listByTerm(termId: string): Promise<ReviewWithContext[]> {
    return this.reviews.filter(review => review.termId === termId).map(review => {
      const term = this.terms.terms.get(review.termId)!;
      const encounter = review.encounterId ? this.encounters.encounters.get(review.encounterId) ?? null : null;
      return { ...review, term: { id: term.id, canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech }, encounter: encounter ? { id: encounter.id, surfaceForm: encounter.surfaceForm, meaningInContext: encounter.meaningInContext, recognition: encounter.recognition, createdAt: encounter.createdAt } : null };
    });
  }
  async randomCandidate(): Promise<NextReviewCandidate | null> {
    const encounter = [...this.encounters.encounters.values()].find(e => e.recognition !== null);
    if (!encounter) return null;
    const term = this.terms.terms.get(encounter.termId)!;
    const capture = this.captures.captures.get(encounter.captureId)!;
    return { encounter, term: { id: term.id, canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech }, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, thumbnailObjectKey: capture.thumbnailObjectKey, contextText: capture.contextText, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, uploadedAt: capture.uploadedAt } };
  }
}

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const reviewService = new ReviewService(new FakeReviewRepository(terms, encounters, captures), terms, encounters, storage, 60);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), reviewService, writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple") });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); storage.reset();
});

async function seedEncounter(recognition: string | null = "uncertain") {
  const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "", generalNote: null });
  const capture = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, thumbnailObjectKey: `thumb-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}` });
  const stored = captures.captures.get(capture.id)!;
  if (stored.objectKey) storage.objects.set(stored.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  if (stored.thumbnailObjectKey) storage.objects.set(stored.thumbnailObjectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  const encounter = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: "ran into", meaningInContext: "bertemu", recognition: recognition as "uncertain", note: null });
  return { term, encounter };
}

describe("review API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/reviews/next")).status).toBe(401);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}/reviews`)).status).toBe(401);
  });

  test("serves a random candidate without touching encounter history", async () => {
    const { encounter } = await seedEncounter("uncertain");
    const response = await app.request("/api/v1/reviews/next?recognition=uncertain,familiar", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { candidate: { term: { canonicalForm: string }; encounter: { id: string; capture: { thumbnailUrl: string | null } } } | null };
    expect(body.candidate?.term.canonicalForm).toBe("run into");
    expect(body.candidate?.encounter.capture.thumbnailUrl).toContain("ttl=60");
    expect(encounters.encounters.get(encounter.id)?.recognition).toBe("uncertain");
  });

  test("returns no candidate when nothing is rated yet", async () => {
    await seedEncounter(null);
    const response = await app.request("/api/v1/reviews/next", { headers: { cookie } });
    expect(await response.json()).toEqual({ candidate: null });
  });

  test("records reviews separately from encounters", async () => {
    const { term, encounter } = await seedEncounter("uncertain");
    const created = await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ encounterId: encounter.id, recognition: "familiar", note: "Still shaky." }) });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ review: { recognition: "familiar", note: "Still shaky." } });
    expect(encounters.encounters.get(encounter.id)?.recognition).toBe("uncertain");

    const listed = await app.request(`/api/v1/terms/${term.id}/reviews`, { headers: { cookie } });
    expect(await listed.json()).toMatchObject({ reviews: [{ recognition: "familiar" }] });

    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: "known" }) })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ encounterId: crypto.randomUUID(), recognition: "known" }) })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: "sideways" }) })).status).toBe(400);
  });
});

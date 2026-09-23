import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { NewTermReview, TermReviewRecord } from "../../src/db/schema";
import type { NextReviewCandidate, ReviewRepository, ReviewWithContext } from "../../src/modules/reviews/review.repository";
import { ReviewService } from "../../src/modules/reviews/review.service";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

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
const reviewRepository = new FakeReviewRepository(terms, encounters, captures);
terms.linkedEncounters = encounters;
terms.linkedReviews = reviewRepository.reviews;
encounters.reviewStore = reviewRepository.reviews;
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const reviewService = new ReviewService(reviewRepository, terms, encounters, storage, 60);
const termService = new TermService(terms);
const encounterService = new EncounterService(encounters, captures, terms);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), reviewService, termService, encounterService, writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple") });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); reviewRepository.reviews.length = 0; storage.reset();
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

  test("moves encounter-linked reviews when an encounter is reassigned", async () => {
    const { term, encounter } = await seedEncounter("uncertain");
    const target = await terms.create({ id: crypto.randomUUID(), canonicalForm: "bail", normalizedForm: "bail", partOfSpeech: "", generalNote: null });
    await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ encounterId: encounter.id, recognition: "familiar" }) });
    await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: "known", note: "General check-in." }) });

    const moved = await app.request(`/api/v1/encounters/${encounter.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: target.id }) });
    expect(moved.status).toBe(200);

    const oldReviews = await (await app.request(`/api/v1/terms/${term.id}/reviews`, { headers: { cookie } })).json() as { reviews: Array<{ recognition: string }> };
    const newReviews = await (await app.request(`/api/v1/terms/${target.id}/reviews`, { headers: { cookie } })).json() as { reviews: Array<{ recognition: string }> };
    expect(oldReviews.reviews.map(review => review.recognition)).toEqual(["known"]);
    expect(newReviews.reviews.map(review => review.recognition)).toEqual(["familiar"]);
  });

  test("moves every review when terms are merged", async () => {
    const { term, encounter } = await seedEncounter("uncertain");
    const target = await terms.create({ id: crypto.randomUUID(), canonicalForm: "bail", normalizedForm: "bail", partOfSpeech: "", generalNote: null });
    await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ encounterId: encounter.id, recognition: "familiar" }) });
    await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: "known" }) });

    const merged = await app.request(`/api/v1/terms/${term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: target.id }) });
    expect(merged.status).toBe(200);
    expect(await merged.json()).toMatchObject({ movedEncounters: 1, movedReviews: 2 });

    const listed = await (await app.request(`/api/v1/terms/${target.id}/reviews`, { headers: { cookie } })).json() as { reviews: Array<{ recognition: string }> };
    expect(listed.reviews.map(review => review.recognition).sort()).toEqual(["familiar", "known"]);
  });
});

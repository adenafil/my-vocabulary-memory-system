import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import type { CaptureStatus } from "../../src/modules/captures/capture.repository";
import type { EncounterRecord, EncounterRepository, EncounterSortOrder, EncounterWithCapture, EncounterWithTerm, NewEncounter, UpdateEncounter } from "../../src/modules/encounters/encounter.repository";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { SearchService } from "../../src/modules/search/search.service";
import type { SearchHit, SearchRepository } from "../../src/modules/search/search.repository";
import { StatsService } from "../../src/modules/stats/stats.service";
import type { RatedEncounter, StatsRepository, TermAggregate } from "../../src/modules/stats/stats.repository";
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
  private sequence = 0;
  private order = new Map<string, number>();
  constructor(private terms: FakeTermRepository, private captures: FakeCaptureRepository) {}
  async create(input: NewEncounter) { const record = { ...input, surfaceForm: input.surfaceForm ?? null, meaningInContext: input.meaningInContext ?? null, recognition: input.recognition ?? null, note: input.note ?? null, createdAt: new Date(), updatedAt: new Date() } as EncounterRecord; this.encounters.set(record.id, record); this.order.set(record.id, this.sequence++); return record; }
  async update(id: string, input: UpdateEncounter) { const current = this.encounters.get(id); if (!current) return null; const updated = { ...current, ...input, updatedAt: new Date() }; this.encounters.set(id, updated); return updated; }
  async delete(id: string) { return this.encounters.delete(id); }
  async listByCapture(captureId: string): Promise<EncounterWithTerm[]> { return [...this.encounters.values()].filter(e => e.captureId === captureId).map(e => { const term = this.terms.terms.get(e.termId)!; return { ...e, term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech } }; }); }
  async listByTerm(termId: string, order: EncounterSortOrder = "asc"): Promise<EncounterWithCapture[]> {
    const rows = [...this.encounters.values()].filter(e => e.termId === termId).map(e => {
      const capture = this.captures.captures.get(e.captureId)!;
      return { ...e, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, thumbnailObjectKey: capture.thumbnailObjectKey, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, sourceUrl: capture.sourceUrl, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt, curatedAt: capture.curatedAt } };
    });
    rows.sort((a, b) => order === "desc" ? b.createdAt.getTime() - a.createdAt.getTime() || (this.order.get(b.id) ?? 0) - (this.order.get(a.id) ?? 0) : a.createdAt.getTime() - b.createdAt.getTime() || (this.order.get(a.id) ?? 0) - (this.order.get(b.id) ?? 0));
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

class FakeStatsRepository implements StatsRepository {
  readonly reviews: Date[] = [];
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async countCapturesByStatus(): Promise<Record<CaptureStatus, number>> {
    const counts: Record<CaptureStatus, number> = { inbox: 0, in_progress: 0, curated: 0, archived: 0 };
    for (const capture of this.captures.captures.values()) counts[capture.status] += 1;
    return counts;
  }
  async countTerms() { return this.terms.terms.size; }
  async countEncounters() { return this.encounters.encounters.size; }
  async termAggregates(): Promise<TermAggregate[]> {
    return [...this.terms.terms.values()].map(term => {
      const related = [...this.encounters.encounters.values()].filter(e => e.termId === term.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      return { termId: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech, encounterCount: related.length, firstSeen: related[0]?.createdAt ?? null, lastSeen: related.at(-1)?.createdAt ?? null };
    });
  }
  async ratedEncounters(): Promise<RatedEncounter[]> {
    return [...this.encounters.encounters.values()]
      .filter(e => e.recognition !== null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(e => ({ termId: e.termId, recognition: e.recognition!, createdAt: e.createdAt, id: e.id }));
  }
  async countDistinctSources() {
    const titles = new Set<string>();
    const types = new Set<string>();
    for (const capture of this.captures.captures.values()) {
      if (capture.sourceTitle) titles.add(capture.sourceTitle);
      if (capture.sourceType) types.add(capture.sourceType);
    }
    return { titles: titles.size, types: types.size };
  }
  async activityCounts(start: Date, endExclusive: Date) {
    const key = (date: Date) => date.toISOString().slice(0, 10);
    const captures = new Map<string, number>();
    const curated = new Map<string, number>();
    const termBuckets = new Map<string, number>();
    const encounterBuckets = new Map<string, number>();
    const reviewBuckets = new Map<string, number>();
    for (const capture of this.captures.captures.values()) {
      if (capture.uploadedAt >= start && capture.uploadedAt < endExclusive) {
        const day = key(capture.uploadedAt);
        captures.set(day, (captures.get(day) ?? 0) + 1);
      }
      if (capture.curatedAt && capture.curatedAt >= start && capture.curatedAt < endExclusive) {
        const day = key(capture.curatedAt);
        curated.set(day, (curated.get(day) ?? 0) + 1);
      }
    }
    for (const term of this.terms.terms.values()) {
      if (term.createdAt >= start && term.createdAt < endExclusive) {
        const day = key(term.createdAt);
        termBuckets.set(day, (termBuckets.get(day) ?? 0) + 1);
      }
    }
    for (const encounter of this.encounters.encounters.values()) {
      if (encounter.createdAt >= start && encounter.createdAt < endExclusive) {
        const day = key(encounter.createdAt);
        encounterBuckets.set(day, (encounterBuckets.get(day) ?? 0) + 1);
      }
    }
    for (const createdAt of this.reviews) {
      if (createdAt >= start && createdAt < endExclusive) {
        const day = key(createdAt);
        reviewBuckets.set(day, (reviewBuckets.get(day) ?? 0) + 1);
      }
    }
    const toList = (counts: Map<string, number>) => [...counts.entries()].map(([day, count]) => ({ day, count }));
    return { captures: toList(captures), curated: toList(curated), terms: toList(termBuckets), encounters: toList(encounterBuckets), reviews: toList(reviewBuckets) };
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
const searchService = new SearchService(new FakeSearchRepository(terms, encounters, captures), storage, 60);
const statsRepository = new FakeStatsRepository(terms, encounters, captures);
const statsService = new StatsService(statsRepository);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, searchService, statsService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

async function seedCapture(status: CaptureStatus = "inbox", extra: Record<string, unknown> = {}) {
  const created = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, thumbnailObjectKey: `thumb-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}` });
  const current = captures.captures.get(created.id)!;
  captures.captures.set(created.id, { ...current, status, ...extra } as typeof current);
  const updated = captures.captures.get(created.id)!;
  if (updated.objectKey) storage.objects.set(updated.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  if (updated.thumbnailObjectKey) storage.objects.set(updated.thumbnailObjectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  return updated;
}

beforeEach(() => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); statsRepository.reviews.length = 0; storage.reset();
});

describe("timeline, search, and stats API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/captures/counts")).status).toBe(401);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}`)).status).toBe(401);
    expect((await app.request("/api/v1/search?query=shell")).status).toBe(401);
    expect((await app.request("/api/v1/stats/overview")).status).toBe(401);
    expect((await app.request("/api/v1/stats/terms")).status).toBe(401);
    expect((await app.request("/api/v1/stats/activity")).status).toBe(401);
  });

  test("counts captures by status", async () => {
    await seedCapture("inbox");
    await seedCapture("inbox");
    await seedCapture("curated");
    await seedCapture("archived");
    const response = await app.request("/api/v1/captures/counts", { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ byStatus: { inbox: 2, in_progress: 0, curated: 1, archived: 1 }, total: 4 });
  });

  test("returns a term timeline with recognition history and capture media", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "", generalNote: null });
    const first = await seedCapture("curated", { contextText: "shelled out for pay-per-view" });
    const second = await seedCapture("curated", { contextText: "shell out for a new laptop" });
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: term.id, surfaceForm: "shelled out", meaningInContext: "mengeluarkan uang", recognition: "unknown", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: term.id, surfaceForm: "shell out", meaningInContext: "membayar", recognition: "known", note: null });

    const response = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { term: TermRecord; encounterCount: number; firstSeen: string | null; lastSeen: string | null; recognitionSequence: string[]; encounters: Array<{ surfaceForm: string | null; capture: { contextText: string | null; imageUrl: string; thumbnailUrl: string | null } }> };
    expect(body.term.id).toBe(term.id);
    expect(body.encounterCount).toBe(2);
    expect(body.recognitionSequence).toEqual(["unknown", "known"]);
    expect(body.firstSeen).toBeTruthy();
    expect(body.lastSeen).toBeTruthy();
    expect(body.encounters).toHaveLength(2);
    expect(body.encounters[0]).toMatchObject({ surfaceForm: "shelled out", capture: { contextText: "shelled out for pay-per-view" } });
    expect(body.encounters[0]?.capture.imageUrl).toContain("ttl=60");
    expect(body.encounters[0]?.capture.thumbnailUrl).toContain("ttl=60");

    const reversed = await app.request(`/api/v1/terms/${term.id}?order=desc`, { headers: { cookie } });
    const reversedBody = await reversed.json() as { encounters: Array<{ surfaceForm: string | null }> };
    expect(reversedBody.encounters[0]?.surfaceForm).toBe("shell out");

    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}`, { headers: { cookie } })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${term.id}?order=sideways`, { headers: { cookie } })).status).toBe(400);
  });

  test("searches across surface forms and capture context", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("inbox", { contextText: "shelled out for pay-per-view" });
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: "shelled out", meaningInContext: "mengeluarkan uang", recognition: "unknown", note: null });

    const bySurface = await app.request("/api/v1/search?query=shelled", { headers: { cookie } });
    expect(bySurface.status).toBe(200);
    expect(await bySurface.json()).toMatchObject({ encounters: [{ term: { canonicalForm: "shell out" }, capture: { contextText: "shelled out for pay-per-view" } }] });

    const byContext = await app.request("/api/v1/search?query=pay-per-view", { headers: { cookie } });
    expect((await byContext.json() as { encounters: unknown[] }).encounters).toHaveLength(1);

    const missing = await app.request("/api/v1/search?query=missingterm", { headers: { cookie } });
    expect((await missing.json() as { encounters: unknown[] }).encounters).toHaveLength(0);

    expect((await app.request("/api/v1/search", { headers: { cookie } })).status).toBe(400);
  });

  test("reports overview statistics with learned and forgotten terms", async () => {
    const learned = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "", generalNote: null });
    const forgotten = await terms.create({ id: crypto.randomUUID(), canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "", generalNote: null });
    const once = await seedCapture("curated", { sourceTitle: "Movie A", sourceType: "film" });
    const twice = await seedCapture("curated", { sourceTitle: "Movie A", sourceType: "film" });
    const third = await seedCapture("inbox", { sourceTitle: "Article B", sourceType: "article" });
    await encounters.create({ id: crypto.randomUUID(), captureId: once.id, termId: learned.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: twice.id, termId: learned.id, surfaceForm: null, meaningInContext: null, recognition: "known", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: once.id, termId: forgotten.id, surfaceForm: null, meaningInContext: null, recognition: "known", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: third.id, termId: forgotten.id, surfaceForm: null, meaningInContext: null, recognition: "familiar", note: null });

    const response = await app.request("/api/v1/stats/overview", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      captures: { total: number; byStatus: Record<string, number> };
      terms: { total: number };
      encounters: { total: number };
      repeatedTerms: { twice: number; thriceOrMore: number };
      mostFrequent: Array<{ term: { canonicalForm: string }; encounterCount: number }>;
      learned: Array<{ term: { canonicalForm: string } }>;
      forgotten: Array<{ term: { canonicalForm: string } }>;
      distinctSources: { titles: number; types: number };
    };
    expect(body.captures).toEqual({ total: 3, byStatus: { inbox: 1, in_progress: 0, curated: 2, archived: 0 } });
    expect(body.terms).toEqual({ total: 2 });
    expect(body.encounters).toEqual({ total: 4 });
    expect(body.repeatedTerms).toEqual({ twice: 2, thriceOrMore: 0 });
    expect(body.mostFrequent).toHaveLength(2);
    expect(body.learned).toMatchObject([{ term: { canonicalForm: "shell out" } }]);
    expect(body.forgotten).toMatchObject([{ term: { canonicalForm: "run into" } }]);
    expect(body.distinctSources).toEqual({ titles: 2, types: 2 });

    const termsResponse = await app.request("/api/v1/stats/terms?sort=frequent&limit=1", { headers: { cookie } });
    expect(termsResponse.status).toBe(200);
    const termsBody = await termsResponse.json() as { terms: Array<{ encounterCount: number; recognitionSequence: string[]; partOfSpeech: string }> };
    expect(termsBody.terms).toHaveLength(1);
    expect(termsBody.terms[0]?.encounterCount).toBe(2);
    expect(termsBody.terms[0]?.recognitionSequence.length).toBe(2);
    expect(termsBody.terms[0]).toHaveProperty("partOfSpeech");
  });

  test("returns a stable seeded random order with part of speech labels", async () => {
    const verb = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "phrasal verb", generalNote: null });
    const noun = await terms.create({ id: crypto.randomUUID(), canonicalForm: "light", normalizedForm: "light", partOfSpeech: "noun", generalNote: null });
    const unlabeled = await terms.create({ id: crypto.randomUUID(), canonicalForm: "pay-per-view", normalizedForm: "pay-per-view", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("curated");
    for (const term of [verb, noun, unlabeled]) {
      await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: null, note: null });
    }

    const first = await app.request("/api/v1/stats/terms?sort=random&seed=seed-one&limit=10", { headers: { cookie } });
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { terms: Array<{ termId: string; canonicalForm: string; partOfSpeech: string }> };
    expect(firstBody.terms).toHaveLength(3);
    expect(new Set(firstBody.terms.map(term => term.termId)).size).toBe(3);
    expect(firstBody.terms.find(term => term.termId === verb.id)?.partOfSpeech).toBe("phrasal verb");
    expect(firstBody.terms.find(term => term.termId === noun.id)?.partOfSpeech).toBe("noun");
    expect(firstBody.terms.find(term => term.termId === unlabeled.id)?.partOfSpeech).toBe("");

    const replay = await app.request("/api/v1/stats/terms?sort=random&seed=seed-one&limit=10", { headers: { cookie } });
    const replayBody = await replay.json() as { terms: Array<{ termId: string }> };
    expect(replayBody.terms.map(term => term.termId)).toEqual(firstBody.terms.map(term => term.termId));

    expect((await app.request("/api/v1/stats/terms?sort=sideways", { headers: { cookie } })).status).toBe(400);
  });

  test("rejects unsupported activity ranges", async () => {
    expect((await app.request("/api/v1/stats/activity?days=10", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?days=366", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?days=abc", { headers: { cookie } })).status).toBe(400);
  });

  test("returns a full year of activity buckets", async () => {
    const response = await app.request("/api/v1/stats/activity?days=365", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { days: number; startDate: string; endDate: string; buckets: Array<{ date: string }> };
    expect(body.days).toBe(365);
    expect(body.buckets).toHaveLength(365);
    expect(body.buckets[0]?.date).toBe(body.startDate);
    expect(body.buckets.at(-1)?.date).toBe(body.endDate);
  });

  test("returns zero-filled activity buckets when there is no data", async () => {
    const response = await app.request("/api/v1/stats/activity?days=7", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { days: number; buckets: Array<{ date: string; captures: number; curated: number; terms: number; encounters: number; reviews: number }>; totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number } };
    expect(body.days).toBe(7);
    expect(body.buckets).toHaveLength(7);
    expect(body.totals).toEqual({ captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 });
    for (const bucket of body.buckets) {
      expect(bucket).toEqual({ date: expect.any(String), captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 });
    }
  });

  test("groups captures, curation, terms, encounters, and reviews by UTC day", async () => {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1_000);
    const outside = new Date(today.getTime() - 10 * 24 * 60 * 60 * 1_000);
    const todayKey = today.toISOString().slice(0, 10);
    const yesterdayKey = yesterday.toISOString().slice(0, 10);

    const first = await seedCapture("curated");
    const second = await seedCapture("inbox");
    const old = await seedCapture("inbox");
    captures.captures.set(first.id, { ...captures.captures.get(first.id)!, uploadedAt: yesterday, curatedAt: yesterday });
    captures.captures.set(second.id, { ...captures.captures.get(second.id)!, uploadedAt: today, curatedAt: null });
    captures.captures.set(old.id, { ...captures.captures.get(old.id)!, uploadedAt: outside, curatedAt: null });

    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "", generalNote: null });
    const termToday = await terms.create({ id: crypto.randomUUID(), canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "", generalNote: null });
    const termOld = await terms.create({ id: crypto.randomUUID(), canonicalForm: "old phrase", normalizedForm: "old phrase", partOfSpeech: "", generalNote: null });
    terms.terms.set(term.id, { ...terms.terms.get(term.id)!, createdAt: yesterday });
    terms.terms.set(termToday.id, { ...terms.terms.get(termToday.id)!, createdAt: today });
    terms.terms.set(termOld.id, { ...terms.terms.get(termOld.id)!, createdAt: outside });
    statsRepository.reviews.push(yesterday, today, outside);

    const firstEncounter = await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    const secondEncounter = await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "known", note: null });
    encounters.encounters.set(firstEncounter.id, { ...encounters.encounters.get(firstEncounter.id)!, createdAt: yesterday });
    encounters.encounters.set(secondEncounter.id, { ...encounters.encounters.get(secondEncounter.id)!, createdAt: today });

    const response = await app.request("/api/v1/stats/activity?days=7", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { days: number; totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number }; buckets: Array<{ date: string; captures: number; curated: number; terms: number; encounters: number; reviews: number }> };
    expect(body.days).toBe(7);
    expect(body.buckets).toHaveLength(7);
    expect(body.totals).toEqual({ captures: 2, curated: 1, terms: 2, encounters: 2, reviews: 2 });
    expect(body.buckets.find((bucket) => bucket.date === yesterdayKey)).toEqual({ date: yesterdayKey, captures: 1, curated: 1, terms: 1, encounters: 1, reviews: 1 });
    expect(body.buckets.find((bucket) => bucket.date === todayKey)).toEqual({ date: todayKey, captures: 1, curated: 0, terms: 1, encounters: 1, reviews: 1 });
    // Inactive days stay visible instead of disappearing.
    expect(body.buckets.filter((bucket) => bucket.captures === 0 && bucket.curated === 0 && bucket.terms === 0 && bucket.encounters === 0 && bucket.reviews === 0).length).toBeGreaterThan(0);
  });

  test("counts a new term and its encounter as two independent recorded events", async () => {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const outside = new Date(today.getTime() - 10 * 24 * 60 * 60 * 1_000);

    const capture = await seedCapture("inbox");
    captures.captures.set(capture.id, { ...captures.captures.get(capture.id)!, uploadedAt: outside, curatedAt: null });

    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "brand new", normalizedForm: "brand new", partOfSpeech: "", generalNote: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: null, note: null });

    const response = await app.request("/api/v1/stats/activity?days=7", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number } };
    expect(body.totals).toEqual({ captures: 0, curated: 0, terms: 1, encounters: 1, reviews: 0 });
  });
});

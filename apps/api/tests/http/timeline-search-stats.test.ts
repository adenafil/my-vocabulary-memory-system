import { createHash } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { DAY_MS, startOfAppDay, toAppDateString } from "../../src/lib/app-day";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import type { CaptureStatus } from "../../src/modules/captures/capture.repository";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { SearchService } from "../../src/modules/search/search.service";
import type { SearchHit, SearchRepository } from "../../src/modules/search/search.repository";
import { StatsService } from "../../src/modules/stats/stats.service";
import type { DueForecastCounts, RatedEncounter, RecognitionTransitionRow, RecapCounts, ReviewHourRow, ReviewLeakageStats, ReviewPaceCounts, ReviewQueueSnapshot, ReviewSpacingStats, StatsRepository, StreakRun, TermAggregate, TermEncounterExcerpt, TermPageRow, WeeklyTransitionRow } from "../../src/modules/stats/stats.repository";
import type { TermRecord } from "../../src/modules/terms/term.repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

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

class FakeStatsRepository implements StatsRepository {
  readonly reviews: Date[] = [];
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async countTerms() { return this.terms.terms.size; }
  async getTermListRevision(): Promise<number> {
    const termFingerprint = [...this.terms.terms.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((term) => [term.id, term.canonicalForm, term.normalizedForm, term.partOfSpeech, term.createdAt.getTime(), term.updatedAt.getTime()]);
    const encounterFingerprint = [...this.encounters.encounters.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((encounter) => [encounter.id, encounter.termId, encounter.createdAt.getTime(), encounter.recognition]);
    return Number.parseInt(createHash("sha1").update(JSON.stringify([termFingerprint, encounterFingerprint])).digest("hex").slice(0, 8), 16);
  }
  async termAggregates(): Promise<TermAggregate[]> {
    return [...this.terms.terms.values()].map(term => {
      const related = [...this.encounters.encounters.values()].filter(e => e.termId === term.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      return { termId: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech, encounterCount: related.length, firstSeen: related[0]?.createdAt ?? null, lastSeen: related.at(-1)?.createdAt ?? null };
    });
  }
  async listTermPage(input: { sort: "frequent" | "recent" | "alpha" | "random"; seed?: string; limit: number; cursor?: { termId: string; encounterCount?: number; lastSeen?: Date | null; canonicalForm?: string; partOfSpeech?: string; randomKey?: string } }): Promise<TermPageRow[]> {
    const seed = input.seed?.trim();
    if (input.sort === "random" && !seed) {
      const { AppError } = await import("../../src/http/errors");
      throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    }
    const aggregates = await this.termAggregates();
    const withKeys: TermPageRow[] = aggregates.map((row) => ({
      ...row,
      ...(input.sort === "random" && seed ? { randomKey: createHash("md5").update(seed + row.termId).digest("hex") } : {}),
    }));
    const sorted = [...withKeys].sort((a, b) => {
      if (input.sort === "random") {
        return (a.randomKey ?? "").localeCompare(b.randomKey ?? "") || a.termId.localeCompare(b.termId);
      }
      if (input.sort === "recent") {
        if (a.lastSeen === null && b.lastSeen === null) {
          return a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
        }
        if (a.lastSeen === null) return 1;
        if (b.lastSeen === null) return -1;
        if (a.lastSeen.getTime() !== b.lastSeen.getTime()) return b.lastSeen.getTime() - a.lastSeen.getTime();
        return a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
      }
      if (input.sort === "alpha") {
        return a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
      }
      return b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
    });
    const cursor = input.cursor;
    if (!cursor) return sorted.slice(0, input.limit);
    const after = sorted.filter((row) => {
      if (input.sort === "frequent") {
        if (row.encounterCount !== cursor.encounterCount) return row.encounterCount < cursor.encounterCount!;
        if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
        if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
        return row.termId > cursor.termId;
      }
      if (input.sort === "recent") {
        const cursorDate = cursor.lastSeen instanceof Date ? cursor.lastSeen : cursor.lastSeen ? new Date(cursor.lastSeen) : null;
        if (cursorDate === null) {
          if (row.lastSeen !== null) return false;
          if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
          if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
          return row.termId > cursor.termId;
        }
        if (row.lastSeen === null) return true;
        if (row.lastSeen.getTime() !== cursorDate.getTime()) return row.lastSeen.getTime() < cursorDate.getTime();
        if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
        if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
        return row.termId > cursor.termId;
      }
      if (input.sort === "alpha") {
        if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
        if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
        return row.termId > cursor.termId;
      }
      if (row.randomKey !== cursor.randomKey) return (row.randomKey ?? "") > (cursor.randomKey ?? "");
      return row.termId > cursor.termId;
    });
    return after.slice(0, input.limit);
  }
  async ratedEncounters(): Promise<RatedEncounter[]> {
    return [...this.encounters.encounters.values()]
      .filter(e => e.recognition !== null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(e => ({ termId: e.termId, recognition: e.recognition!, createdAt: e.createdAt, id: e.id }));
  }
  async ratedEncountersForTerms(termIds: string[]): Promise<RatedEncounter[]> {
    const wanted = new Set(termIds);
    return [...this.encounters.encounters.values()]
      .filter(e => e.recognition !== null && wanted.has(e.termId))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map(e => ({ termId: e.termId, recognition: e.recognition!, createdAt: e.createdAt, id: e.id }));
  }
  async latestEncountersForTerms(termIds: string[]): Promise<TermEncounterExcerpt[]> {
    const wanted = new Set(termIds);
    const recorded = (value: string | null) => value !== null && value.trim() !== "";
    const rows = [...this.encounters.encounters.values()]
      .filter(e => wanted.has(e.termId) && (recorded(e.meaningInContext) || recorded(e.note)))
      .sort((a, b) => a.termId.localeCompare(b.termId) || b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    const latest = new Map<string, TermEncounterExcerpt>();
    for (const row of rows) {
      if (!latest.has(row.termId)) latest.set(row.termId, { termId: row.termId, meaningInContext: row.meaningInContext, note: row.note });
    }
    return [...latest.values()];
  }
  async activityCounts(start: Date, endExclusive: Date) {
    const key = (date: Date) => toAppDateString(date);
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
  async activityYears(): Promise<number[]> {
    const years = new Set<number>();
    const add = (date: Date | null | undefined) => {
      if (date) years.add(Number(toAppDateString(date).slice(0, 4)));
    };
    for (const capture of this.captures.captures.values()) {
      add(capture.uploadedAt);
      add(capture.curatedAt);
    }
    for (const term of this.terms.terms.values()) add(term.createdAt);
    for (const encounter of this.encounters.encounters.values()) add(encounter.createdAt);
    for (const createdAt of this.reviews) add(createdAt);
    return [...years].sort((a, b) => b - a);
  }
  async reviewQueueSnapshot(): Promise<ReviewQueueSnapshot> {
    const latest = new Map<string, { recognition: "unknown" | "familiar" | "uncertain" | "known"; at: number; id: string }>();
    for (const encounter of this.encounters.encounters.values()) {
      const previous = latest.get(encounter.termId);
      if (!previous || encounter.createdAt.getTime() > previous.at || (encounter.createdAt.getTime() === previous.at && encounter.id > previous.id)) {
        latest.set(encounter.termId, { recognition: encounter.recognition, at: encounter.createdAt.getTime(), id: encounter.id });
      }
    }
    const eligibleByRecognition: ReviewQueueSnapshot["eligibleByRecognition"] = { unknown: 0, familiar: 0, uncertain: 0, known: 0 };
    for (const row of latest.values()) {
      eligibleByRecognition[row.recognition] += 1;
    }
    return {
      reviewable: latest.size,
      neverReviewed: latest.size,
      inCooldown: 0,
      eligible: latest.size,
      eligibleByRecognition,
    };
  }
  async reviewPace(input: { todayStart: Date; start7: Date; start30: Date }): Promise<ReviewPaceCounts> {
    const since = (from: Date) => this.reviews.filter((date) => date >= from);
    return {
      reviewsTotal: this.reviews.length,
      reviewsToday: since(input.todayStart).length,
      reviewsLast7Days: since(input.start7).length,
      reviewsLast30Days: since(input.start30).length,
      activeDaysLast30Days: new Set(since(input.start30).map((date) => date.toISOString().slice(0, 10))).size,
      termsLast7Days: [...this.terms.terms.values()].filter((term) => term.createdAt >= input.start7).length,
      termsLast30Days: [...this.terms.terms.values()].filter((term) => term.createdAt >= input.start30).length,
    };
  }
  async reviewSpacing(): Promise<ReviewSpacingStats> {
    return { medianRepeatIntervalDays: null, medianFirstReviewLatencyHours: null, termsReviewedOnce: 0, termsReviewedTwiceOrMore: 0 };
  }
  async reviewLeakage(): Promise<ReviewLeakageStats> {
    return { sameDayRepeats: 0, sameSittingRepeats: 0, medianSecondsPerReview: null };
  }
  async recapCounts(): Promise<RecapCounts> {
    return { reviews: [], reviewTerms: [], newTerms: [], captures: [], curated: [], encounters: [], known: [], transitions: [], sessions: [] };
  }
  async streakRuns(): Promise<StreakRun[]> {
    return [];
  }
  async dueForecast(): Promise<DueForecastCounts> {
    return { neverReviewed: 0, overdue: 0, dueToday: 0, days: [] };
  }
  async recognitionTransitions(): Promise<RecognitionTransitionRow[]> {
    return [];
  }
  async weeklyTransitions(): Promise<WeeklyTransitionRow[]> {
    return [];
  }
  async reviewHours(): Promise<ReviewHourRow[]> {
    return [];
  }
}

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
terms.linkedEncounters = encounters;
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const encounterService = new EncounterService(encounters, captures, terms);
const searchService = new SearchService(new FakeSearchRepository(terms, encounters, captures), captures);
const statsRepository = new FakeStatsRepository(terms, encounters, captures);
const statsService = new StatsService(statsRepository);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, searchService, statsService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

async function seedCapture(status: CaptureStatus = "inbox", extra: Record<string, unknown> = {}) {
  const created = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}` });
  const current = captures.captures.get(created.id)!;
  captures.captures.set(created.id, { ...current, status, ...extra } as typeof current);
  const updated = captures.captures.get(created.id)!;
  if (updated.objectKey) storage.objects.set(updated.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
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
    expect((await app.request("/api/v1/stats/learning")).status).toBe(401);
    expect((await app.request("/api/v1/stats/review-health")).status).toBe(401);
    expect((await app.request("/api/v1/stats/terms")).status).toBe(401);
    expect((await app.request("/api/v1/stats/activity")).status).toBe(401);
    expect((await app.request("/api/v1/stats/activity/years")).status).toBe(401);
  });

  test("describes the weekly learning recap, forecast, and movement", async () => {
    const response = await app.request("/api/v1/stats/learning", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      recap: { current: { days: unknown[]; totals: { reviews: number } }; previous: { days: unknown[] } };
      streak: { current: number; longest: number; activeDaysThisWeek: number; lastActiveDate: string | null };
      forecast: { readyNow: number; days: unknown[] };
      movement: { weeks: unknown[]; matrix: Record<string, Record<string, number>> };
      hours: unknown[];
    };
    expect(body.recap.current.days).toHaveLength(7);
    expect(body.recap.previous.days).toHaveLength(7);
    expect(body.recap.current.totals.reviews).toBe(0);
    expect(body.streak).toEqual({ current: 0, longest: 0, activeDaysThisWeek: 0, lastActiveDate: null });
    expect(body.forecast.readyNow).toBe(0);
    expect(body.forecast.days).toHaveLength(7);
    expect(body.movement.weeks).toHaveLength(8);
    expect(body.movement.matrix.unknown?.known).toBe(0);
    expect(body.hours).toHaveLength(24);
  });

  test("describes the review queue, pace, spacing, leakage, and projection", async () => {
    const fresh = await terms.create({ id: crypto.randomUUID(), canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "", generalNote: null });
    const resting = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "verb", generalNote: null });
    const first = await seedCapture("curated");
    const second = await seedCapture("curated");
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: fresh.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: resting.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    statsRepository.reviews.push(new Date());

    const response = await app.request("/api/v1/stats/review-health", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      queue: { reviewable: number; neverReviewed: number; eligible: number; inCooldown: number };
      pace: { reviewsToday: number; goal: number; goalMet: boolean; progressPercent: number; averagePerActiveDay: number; inflowPerDay: { last7Days: number } };
      spacing: { termsReviewedOnce: number; neverRepeatedPercent: number | null };
      leakage: { sameDayRepeats: number; sameSittingRepeats: number };
      projection: { current: { rate: number; turnaroundDays: number | null }; scenarios: Array<{ reviewsPerDay: number; isGoal: boolean }>; suggestedDailyReviews: number };
    };
    expect(body.queue.reviewable).toBe(2);
    expect(body.queue.eligible).toBe(2);
    expect(body.queue.inCooldown).toBe(0);
    expect(body.pace.goal).toBe(60);
    expect(body.pace.goalMet).toBe(false);
    expect(body.pace.progressPercent).toBe(2);
    expect(body.spacing.termsReviewedOnce).toBeGreaterThanOrEqual(0);
    expect(body.leakage.sameDayRepeats).toBe(0);
    expect(body.projection.scenarios.some((scenario) => scenario.isGoal)).toBe(true);
    expect(body.projection.suggestedDailyReviews).toBeGreaterThanOrEqual(30);
    expect(body.projection.suggestedDailyReviews).toBeLessThanOrEqual(120);
    expect(body.pace.inflowPerDay.last7Days).toBeGreaterThan(0);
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
    const first = await seedCapture("curated", {
      contextText: "shelled out for pay-per-view",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
      subtitleStartMs: 90_000,
      subtitleEndMs: 91_500,
    });
    const second = await seedCapture("curated", { contextText: "shell out for a new laptop" });
    await encounters.create({ id: crypto.randomUUID(), captureId: first.id, termId: term.id, surfaceForm: "shelled out", meaningInContext: "mengeluarkan uang", recognition: "unknown", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: second.id, termId: term.id, surfaceForm: "shell out", meaningInContext: "membayar", recognition: "known", note: null });

    const response = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { term: TermRecord; encounterCount: number; firstSeen: string | null; lastSeen: string | null; recognitionSequence: string[]; encounters: Array<{ surfaceForm: string | null; capture: { contextText: string | null; imageUrl: string; sourceUrl: string | null; subtitleStartMs: number | null; subtitleEndMs: number | null } }> };
    expect(body.term.id).toBe(term.id);
    expect(body.encounterCount).toBe(2);
    expect(body.recognitionSequence).toEqual(["unknown", "known"]);
    expect(body.firstSeen).toBeTruthy();
    expect(body.lastSeen).toBeTruthy();
    expect(body.encounters).toHaveLength(2);
    expect(body.encounters[0]).toMatchObject({
      surfaceForm: "shelled out",
      capture: {
        contextText: "shelled out for pay-per-view",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
        subtitleStartMs: 90_000,
        subtitleEndMs: 91_500,
      },
    });
    expect(body.encounters[0]?.capture.imageUrl).toContain("ttl=60");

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
    expect(await bySurface.json()).toMatchObject({ encounters: [{ frameId: null, term: { canonicalForm: "shell out" }, capture: { contextText: "shelled out for pay-per-view" } }] });

    const byContext = await app.request("/api/v1/search?query=pay-per-view", { headers: { cookie } });
    expect((await byContext.json() as { encounters: unknown[] }).encounters).toHaveLength(1);

    const missing = await app.request("/api/v1/search?query=missingterm", { headers: { cookie } });
    expect((await missing.json() as { encounters: unknown[] }).encounters).toHaveLength(0);

    expect((await app.request("/api/v1/search", { headers: { cookie } })).status).toBe(400);
  });

  test("resolves the encounter frame on merged-capture search hits", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shared word", normalizedForm: "shared word", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("in_progress", { contextText: "The shared word appears first. The shared word appears second." });
    const primaryFrameId = crypto.randomUUID();
    const secondFrameId = crypto.randomUUID();
    const frame = (id: string, isPrimary: boolean, objectKey: string, startMs: number, kindContext: string) => ({
      id,
      isPrimary,
      sourceCaptureId: capture.id,
      objectKey,
      originalFilename: `${id}.webp`,
      mimeType: "image/webp",
      byteSize: 20,
      width: 100,
      height: 100,
      mediaVersion: 1,
      subtitleStartMs: startMs,
      subtitleEndMs: startMs + 1_000,
      contextText: kindContext,
      sourceUrl: null,
    });
    captures.frames.set(capture.id, [
      frame(primaryFrameId, true, capture.objectKey!, 1_000, "The shared word appears first."),
      frame(secondFrameId, false, `second-${crypto.randomUUID()}.webp`, 3_000, "The shared word appears second."),
    ]);
    const [paragraph] = await captures.saveThreadItems(capture.id, [
      { text: "The shared word appears second." },
    ]) as Array<{ id: string }>;
    await encounters.create({
      id: crypto.randomUUID(),
      captureId: capture.id,
      termId: term.id,
      threadItemId: paragraph!.id,
      surfaceForm: "shared word",
      meaningInContext: null,
      recognition: "unknown",
      note: null,
    });

    const response = await app.request("/api/v1/search?query=shared", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { encounters: Array<{ frameId: string | null }> };
    expect(body.encounters[0]?.frameId).toBe(secondFrameId);
  });

  test("finds encounters through a Thread paragraph translation", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "hat-trick", normalizedForm: "hat-trick", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("in_progress");
    const [paragraph] = await captures.saveThreadItems(capture.id, [
      { text: "He scored a hat-trick in the final.", translation: "Dia mencetak trigol di final." },
    ]) as Array<{ id: string }>;
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, threadItemId: paragraph!.id, surfaceForm: "hat-trick", meaningInContext: null, recognition: "unknown", note: null });

    const response = await app.request("/api/v1/search?query=trigol", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { encounters: Array<{ threadItem: { id: string; position: number; text: string } | null }> };
    expect(body.encounters).toHaveLength(1);
    expect(body.encounters[0]?.threadItem).toEqual({ id: paragraph!.id, position: 1, text: "He scored a hat-trick in the final." });
  });

  test("reports learned and forgotten terms", async () => {
    const learned = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "verb", generalNote: null });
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
      learned: Array<{ term: { canonicalForm: string } }>;
      forgotten: Array<{ term: { canonicalForm: string } }>;
    };
    expect(body).not.toHaveProperty("mostFrequent");
    expect(body).not.toHaveProperty("captures");
    expect(body).not.toHaveProperty("repeatedTerms");
    expect(body).not.toHaveProperty("distinctSources");
    expect(body.learned).toMatchObject([{ term: { canonicalForm: "shell out" } }]);
    expect(body.forgotten).toMatchObject([{ term: { canonicalForm: "run into" } }]);

    const termsResponse = await app.request("/api/v1/stats/terms?sort=frequent&limit=1", { headers: { cookie } });
    expect(termsResponse.status).toBe(200);
    const termsBody = await termsResponse.json() as { terms: Array<{ encounterCount: number; recognitionSequence: string[]; partOfSpeech: string }>; total: number; nextCursor: string | null };
    expect(termsBody.terms).toHaveLength(1);
    expect(termsBody.terms[0]?.encounterCount).toBe(2);
    expect(termsBody.terms[0]?.recognitionSequence.length).toBe(2);
    expect(termsBody.terms[0]).toHaveProperty("partOfSpeech");
    expect(termsBody.total).toBe(2);
    expect(termsBody.nextCursor).toBeTruthy();

    const secondPage = await app.request(`/api/v1/stats/terms?sort=frequent&limit=1&cursor=${encodeURIComponent(termsBody.nextCursor!)}`, { headers: { cookie } });
    expect(secondPage.status).toBe(200);
    const secondBody = await secondPage.json() as { terms: Array<{ encounterCount: number }>; total: number; nextCursor: string | null };
    expect(secondBody.terms).toHaveLength(1);
    expect(secondBody.total).toBe(2);
    expect(secondBody.nextCursor).toBeNull();
  });

  test("returns a stable seeded random order with part of speech labels", async () => {
    const verb = await terms.create({ id: crypto.randomUUID(), canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "phrasal verb", generalNote: null });
    const noun = await terms.create({ id: crypto.randomUUID(), canonicalForm: "light", normalizedForm: "light", partOfSpeech: "noun", generalNote: null });
    const unlabeled = await terms.create({ id: crypto.randomUUID(), canonicalForm: "pay-per-view", normalizedForm: "pay-per-view", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("curated");
    for (const term of [verb, noun, unlabeled]) {
      await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    }

    const first = await app.request("/api/v1/stats/terms?sort=random&seed=seed-one&limit=10", { headers: { cookie } });
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { terms: Array<{ termId: string; canonicalForm: string; partOfSpeech: string }>; total: number; nextCursor: string | null };
    expect(firstBody.terms).toHaveLength(3);
    expect(firstBody.total).toBe(3);
    expect(firstBody.nextCursor).toBeNull();
    expect(new Set(firstBody.terms.map(term => term.termId)).size).toBe(3);
    expect(firstBody.terms.find(term => term.termId === verb.id)?.partOfSpeech).toBe("phrasal verb");
    expect(firstBody.terms.find(term => term.termId === noun.id)?.partOfSpeech).toBe("noun");
    expect(firstBody.terms.find(term => term.termId === unlabeled.id)?.partOfSpeech).toBe("");

    const replay = await app.request("/api/v1/stats/terms?sort=random&seed=seed-one&limit=10", { headers: { cookie } });
    const replayBody = await replay.json() as { terms: Array<{ termId: string }>; total: number; nextCursor: string | null };
    expect(replayBody.terms.map(term => term.termId)).toEqual(firstBody.terms.map(term => term.termId));

    expect((await app.request("/api/v1/stats/terms?sort=sideways", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/terms?sort=random&limit=10", { headers: { cookie } })).status).toBe(400);
  });

  test("pages through seeded random terms without repeating rows", async () => {
    const ids: string[] = [];
    for (const name of ["alpha", "bravo", "charlie", "delta", "echo"]) {
      const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: name, normalizedForm: name, partOfSpeech: "", generalNote: null });
      ids.push(term.id);
    }
    const capture = await seedCapture("curated");
    for (const id of ids) {
      await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    }

    const first = await app.request("/api/v1/stats/terms?sort=random&seed=seed-one&limit=2", { headers: { cookie } });
    const firstBody = await first.json() as { terms: Array<{ termId: string }>; total: number; nextCursor: string | null };
    expect(firstBody.total).toBe(5);
    expect(firstBody.terms).toHaveLength(2);
    expect(firstBody.nextCursor).toBeTruthy();

    const second = await app.request(`/api/v1/stats/terms?sort=random&seed=seed-one&limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    const secondBody = await second.json() as { terms: Array<{ termId: string }>; total: number; nextCursor: string | null };
    expect(secondBody.terms).toHaveLength(2);

    const third = await app.request(`/api/v1/stats/terms?sort=random&seed=seed-one&limit=2&cursor=${encodeURIComponent(secondBody.nextCursor!)}`, { headers: { cookie } });
    const thirdBody = await third.json() as { terms: Array<{ termId: string }>; total: number; nextCursor: string | null };
    expect(thirdBody.terms).toHaveLength(1);
    expect(thirdBody.nextCursor).toBeNull();

    const seen = [...firstBody.terms, ...secondBody.terms, ...thirdBody.terms].map(term => term.termId);
    expect(new Set(seen).size).toBe(5);
  });

  test("includes terms without encounters in the total", async () => {
    const lonely = await terms.create({ id: crypto.randomUUID(), canonicalForm: "lonely", normalizedForm: "lonely", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("curated");
    const busy = await terms.create({ id: crypto.randomUUID(), canonicalForm: "busy", normalizedForm: "busy", partOfSpeech: "", generalNote: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: busy.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });

    const response = await app.request("/api/v1/stats/terms?sort=alpha&limit=10", { headers: { cookie } });
    const body = await response.json() as { terms: Array<{ termId: string; encounterCount: number }>; total: number; nextCursor: string | null };
    expect(body.total).toBe(2);
    expect(body.terms).toHaveLength(2);
    expect(body.terms.find(term => term.termId === lonely.id)?.encounterCount).toBe(0);
  });

  test("reports the latest recorded meaning and encounter note per term", async () => {
    const cutOut = await terms.create({ id: crypto.randomUUID(), canonicalForm: "cut out", normalizedForm: "cut out", partOfSpeech: "phrasal verb", generalNote: null });
    const ripe = await terms.create({ id: crypto.randomUUID(), canonicalForm: "ripe", normalizedForm: "ripe", partOfSpeech: "adjective", generalNote: null });
    const accomplice = await terms.create({ id: crypto.randomUUID(), canonicalForm: "accomplice", normalizedForm: "accomplice", partOfSpeech: "noun", generalNote: null });
    const dim = await terms.create({ id: crypto.randomUUID(), canonicalForm: "dim", normalizedForm: "dim", partOfSpeech: "adjective", generalNote: null });
    const stark = await terms.create({ id: crypto.randomUUID(), canonicalForm: "stark", normalizedForm: "stark", partOfSpeech: "adjective", generalNote: null });
    const capture = await seedCapture("curated");
    const now = new Date();
    const earlier = new Date(now.getTime() - 60_000);
    const cutOutOlder = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: cutOut.id, surfaceForm: null, meaningInContext: "to remove something by cutting", recognition: "unknown", note: "noted in class" });
    const cutOutNewer = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: cutOut.id, surfaceForm: null, meaningInContext: "to stop doing something", recognition: "unknown", note: null });
    const ripeOlder = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: ripe.id, surfaceForm: null, meaningInContext: "ready to eat", recognition: "unknown", note: null });
    const ripeNewer = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: ripe.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: accomplice.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    const dimOlder = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: dim.id, surfaceForm: null, meaningInContext: "not bright", recognition: "unknown", note: null });
    const dimNewer = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: dim.id, surfaceForm: null, meaningInContext: "   ", recognition: "unknown", note: "" });
    const starkOlder = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: stark.id, surfaceForm: null, meaningInContext: "bare and plain", recognition: "unknown", note: null });
    const starkNewer = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: stark.id, surfaceForm: null, meaningInContext: "", recognition: "unknown", note: "line from a book" });
    encounters.encounters.set(cutOutOlder.id, { ...encounters.encounters.get(cutOutOlder.id)!, createdAt: earlier });
    encounters.encounters.set(cutOutNewer.id, { ...encounters.encounters.get(cutOutNewer.id)!, createdAt: now });
    encounters.encounters.set(ripeOlder.id, { ...encounters.encounters.get(ripeOlder.id)!, createdAt: earlier });
    encounters.encounters.set(ripeNewer.id, { ...encounters.encounters.get(ripeNewer.id)!, createdAt: now });
    encounters.encounters.set(dimOlder.id, { ...encounters.encounters.get(dimOlder.id)!, createdAt: earlier });
    encounters.encounters.set(dimNewer.id, { ...encounters.encounters.get(dimNewer.id)!, createdAt: now });
    encounters.encounters.set(starkOlder.id, { ...encounters.encounters.get(starkOlder.id)!, createdAt: earlier });
    encounters.encounters.set(starkNewer.id, { ...encounters.encounters.get(starkNewer.id)!, createdAt: now });

    const response = await app.request("/api/v1/stats/terms?sort=alpha&limit=10", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { terms: Array<{ termId: string; latestEncounter: { meaningInContext: string | null; note: string | null } | null }> };
    expect(body.terms.find(term => term.termId === cutOut.id)?.latestEncounter).toEqual({ meaningInContext: "to stop doing something", note: null });
    // The newest encounter for "ripe" recorded nothing, so the earlier meaning still previews.
    expect(body.terms.find(term => term.termId === ripe.id)?.latestEncounter).toEqual({ meaningInContext: "ready to eat", note: null });
    expect(body.terms.find(term => term.termId === accomplice.id)?.latestEncounter).toBeNull();
    // Blank values — empty or whitespace-only — are treated as nothing recorded, so they never shadow older content.
    expect(body.terms.find(term => term.termId === dim.id)?.latestEncounter).toEqual({ meaningInContext: "not bright", note: null });
    // A blank meaning still previews when the same encounter carries a real note; the blank field is normalized to null.
    expect(body.terms.find(term => term.termId === stark.id)?.latestEncounter).toEqual({ meaningInContext: null, note: "line from a book" });
  });

  test("rejects a cursor that does not match the sort or seed", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("curated");
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    const other = await terms.create({ id: crypto.randomUUID(), canonicalForm: "bravo", normalizedForm: "bravo", partOfSpeech: "", generalNote: null });
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: other.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });

    const first = await app.request("/api/v1/stats/terms?sort=alpha&limit=1", { headers: { cookie } });
    const firstBody = await first.json() as { nextCursor: string | null };
    expect(firstBody.nextCursor).toBeTruthy();
    expect((await app.request(`/api/v1/stats/terms?sort=frequent&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/terms?sort=alpha&limit=1&cursor=not-a-cursor", { headers: { cookie } })).status).toBe(400);
  });

  test("returns 409 when a term is added mid-pagination", async () => {
    for (const name of ["alpha", "bravo"]) {
      const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: name, normalizedForm: name, partOfSpeech: "", generalNote: null });
      const capture = await seedCapture("curated");
      await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    }
    const first = await app.request("/api/v1/stats/terms?sort=alpha&limit=1", { headers: { cookie } });
    const firstBody = await first.json() as { terms: Array<{ termId: string; canonicalForm: string }>; total: number; nextCursor: string | null };
    expect(firstBody.total).toBe(2);
    expect(firstBody.nextCursor).toBeTruthy();

    await terms.create({ id: crypto.randomUUID(), canonicalForm: "aardvark", normalizedForm: "aardvark", partOfSpeech: "", generalNote: null });

    const second = await app.request(`/api/v1/stats/terms?sort=alpha&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(409);
    const secondBody = await second.json() as { error: { code: string } };
    expect(secondBody.error.code).toBe("TERM_LIST_CHANGED");

    const fresh = await app.request("/api/v1/stats/terms?sort=alpha&limit=10", { headers: { cookie } });
    const freshBody = await fresh.json() as { total: number };
    expect(freshBody.total).toBe(3);
  });

  test("returns 409 when a rename moves an unseen term across an alpha cursor", async () => {
    const alpha = await terms.create({ id: crypto.randomUUID(), canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "", generalNote: null });
    await terms.create({ id: crypto.randomUUID(), canonicalForm: "bravo", normalizedForm: "bravo", partOfSpeech: "", generalNote: null });
    const charlie = await terms.create({ id: crypto.randomUUID(), canonicalForm: "charlie", normalizedForm: "charlie", partOfSpeech: "", generalNote: null });
    void alpha;
    const first = await app.request("/api/v1/stats/terms?sort=alpha&limit=1", { headers: { cookie } });
    const firstBody = await first.json() as { nextCursor: string | null };
    expect(firstBody.nextCursor).toBeTruthy();

    await terms.update(charlie.id, { canonicalForm: "aardvark", normalizedForm: "aardvark" });

    const second = await app.request(`/api/v1/stats/terms?sort=alpha&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(409);
  });

  test("returns 409 when an encounter is deleted mid-pagination", async () => {
    const one = await terms.create({ id: crypto.randomUUID(), canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "", generalNote: null });
    const two = await terms.create({ id: crypto.randomUUID(), canonicalForm: "bravo", normalizedForm: "bravo", partOfSpeech: "", generalNote: null });
    const capture = await seedCapture("curated");
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: one.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });
    const doomed = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: two.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });

    const first = await app.request("/api/v1/stats/terms?sort=recent&limit=1", { headers: { cookie } });
    const firstBody = await first.json() as { nextCursor: string | null };
    expect(firstBody.nextCursor).toBeTruthy();

    await encounters.delete(doomed.id);

    const second = await app.request(`/api/v1/stats/terms?sort=recent&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`, { headers: { cookie } });
    expect(second.status).toBe(409);
  });

  test("rejects unsupported activity ranges", async () => {
    expect((await app.request("/api/v1/stats/activity?days=10", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?days=366", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?days=abc", { headers: { cookie } })).status).toBe(400);
  });

  test("rejects malformed custom activity ranges", async () => {
    expect((await app.request("/api/v1/stats/activity?start=2026-01-01", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?end=2026-01-01", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?days=7&start=2026-01-01&end=2026-01-02", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?start=2026-01-03&end=2026-01-01", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?start=2026-02-31&end=2026-03-02", { headers: { cookie } })).status).toBe(400);
    expect((await app.request("/api/v1/stats/activity?start=2010-01-01&end=2026-01-01", { headers: { cookie } })).status).toBe(400);
  });

  test("returns an inclusive custom activity range", async () => {
    const response = await app.request("/api/v1/stats/activity?start=2020-01-01&end=2020-01-03", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { days: number; startDate: string; endDate: string; buckets: Array<{ date: string }> };
    expect(body.days).toBe(3);
    expect(body.startDate).toBe("2020-01-01");
    expect(body.endDate).toBe("2020-01-03");
    expect(body.buckets.map((bucket) => bucket.date)).toEqual(["2020-01-01", "2020-01-02", "2020-01-03"]);
  });

  test("defaults activity to the original 30-day window", async () => {
    const response = await app.request("/api/v1/stats/activity", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { days: number; buckets: unknown[] };
    expect(body.days).toBe(30);
    expect(body.buckets).toHaveLength(30);
  });

  test("lists the calendar years available to the activity picker", async () => {
    const old = await seedCapture("inbox");
    captures.captures.set(old.id, { ...captures.captures.get(old.id)!, uploadedAt: new Date("2020-05-01T00:00:00Z") });
    const currentYear = Number(toAppDateString(startOfAppDay(new Date())).slice(0, 4));

    const response = await app.request("/api/v1/stats/activity/years", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { years: number[] };
    expect(body.years[0]).toBe(currentYear);
    expect(body.years).toContain(2020);
    expect(body.years).toContain(currentYear);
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

  test("groups captures, curation, terms, encounters, and reviews by WIB day", async () => {
    const now = new Date();
    const today = startOfAppDay(now);
    const yesterday = new Date(today.getTime() - DAY_MS);
    const outside = new Date(today.getTime() - 10 * DAY_MS);
    const todayKey = toAppDateString(today);
    const yesterdayKey = toAppDateString(yesterday);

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
    await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: null, meaningInContext: null, recognition: "unknown", note: null });

    const response = await app.request("/api/v1/stats/activity?days=7", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number } };
    expect(body.totals).toEqual({ captures: 0, curated: 0, terms: 1, encounters: 1, reviews: 0 });
  });
});

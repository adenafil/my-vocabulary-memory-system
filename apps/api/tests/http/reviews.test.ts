import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { NewTermReview, TermReviewRecord } from "../../src/db/schema";
import type { NextReviewCandidate, ReviewableTermSummary, ReviewRepository, ReviewWithContext } from "../../src/modules/reviews/review.repository";
import type { PreferenceRepository, UserPreferences } from "../../src/modules/preferences/preference.repository";
import { ReviewService, reviewSeedKey } from "../../src/modules/reviews/review.service";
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
  now = new Date("2026-09-24T10:00:00.000Z");
  constructor(private terms: FakeTermRepository, private encounters: FakeEncounterRepository, private captures: FakeCaptureRepository) {}
  async create(input: NewTermReview) { const record = { ...input, encounterId: input.encounterId ?? null, note: input.note ?? null, createdAt: input.createdAt ?? this.now } as TermReviewRecord; this.reviews.push(record); return record; }
  async listByTerm(termId: string): Promise<ReviewWithContext[]> {
    return this.reviews.filter(review => review.termId === termId).map(review => {
      const term = this.terms.terms.get(review.termId)!;
      const encounter = review.encounterId ? this.encounters.encounters.get(review.encounterId) ?? null : null;
      return { ...review, term: { id: term.id, canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech }, encounter: encounter ? { id: encounter.id, surfaceForm: encounter.surfaceForm, meaningInContext: encounter.meaningInContext, recognition: encounter.recognition, createdAt: encounter.createdAt } : null };
    });
  }
  async listReviewableTerms(input: { captureSessionId?: string } = {}): Promise<ReviewableTermSummary[]> {
    const latestRecognition = new Map<string, ReviewableTermSummary>();
    const latestReview = new Map<string, Date>();
    for (const encounter of [...this.encounters.encounters.values()].sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || (left.id < right.id ? -1 : 1))) {
      if (input.captureSessionId && this.captures.captures.get(encounter.captureId)?.captureSessionId !== input.captureSessionId) continue;
      latestRecognition.set(encounter.termId, { termId: encounter.termId, recognition: encounter.recognition, lastReviewedAt: null });
    }
    for (const review of [...this.reviews].sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || (left.id < right.id ? -1 : 1))) latestReview.set(review.termId, review.createdAt);
    return [...latestRecognition.values()].map(value => ({ ...value, lastReviewedAt: latestReview.get(value.termId) ?? null }));
  }
  async randomEncounter(termId: string, recognition: ReviewableTermSummary["recognition"], seed?: string, captureSessionId?: string): Promise<NextReviewCandidate | null> {
    const matches = [...this.encounters.encounters.values()].filter(value => value.termId === termId && value.recognition === recognition && (!captureSessionId || this.captures.captures.get(value.captureId)?.captureSessionId === captureSessionId));
    if (matches.length === 0) return null;
    const trimmedSeed = seed?.trim() || undefined;
    const encounter = trimmedSeed
      ? [...matches].sort((left, right) => reviewSeedKey(trimmedSeed, left.id).localeCompare(reviewSeedKey(trimmedSeed, right.id)) || (left.id < right.id ? -1 : 1))[0]!
      : matches[0]!;
    const term = this.terms.terms.get(encounter.termId)!;
    const capture = this.captures.captures.get(encounter.captureId)!;
    const threadItem = encounter.threadItemId
      ? (this.captures.threadItems.get(encounter.captureId) ?? []).find(item => item.id === encounter.threadItemId) ?? null
      : null;
    return { encounter, term: { id: term.id, canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech, generalNote: term.generalNote }, threadItem: threadItem ? { id: threadItem.id, position: threadItem.position, text: threadItem.text } : null, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, contextText: capture.contextText, translation: capture.translation, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, sourceUrl: capture.sourceUrl, subtitleStartMs: capture.subtitleStartMs ?? null, subtitleEndMs: capture.subtitleEndMs ?? null, uploadedAt: capture.uploadedAt } };
  }
  async progressCounts(input: { dayStart: Date; dayEnd: Date; cutoff: Date }): Promise<{ today: number; eligible: number; neverReviewed: number }> {
    const reviewable = new Set([...this.encounters.encounters.values()].map(encounter => encounter.termId));
    let eligible = 0;
    let neverReviewed = 0;
    for (const termId of reviewable) {
      const latest = this.reviews
        .filter(review => review.termId === termId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id))[0];
      if (!latest) {
        neverReviewed += 1;
        eligible += 1;
      } else if (latest.createdAt <= input.cutoff) {
        eligible += 1;
      }
    }
    return {
      today: this.reviews.filter(review => review.createdAt >= input.dayStart && review.createdAt < input.dayEnd).length,
      eligible,
      neverReviewed,
    };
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
class FakePreferenceRepository {
  value: UserPreferences = { defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7 };

  async get(): Promise<UserPreferences> {
    return this.value;
  }

  async update(
    _userId: string,
    input: {
      defaultWorkspace?: UserPreferences["defaultWorkspace"] | undefined;
      reviewDailyGoal?: number | undefined;
      reviewIntervalDays?: number | undefined;
    },
  ): Promise<UserPreferences> {
    this.value = {
      ...this.value,
      ...(input.defaultWorkspace !== undefined ? { defaultWorkspace: input.defaultWorkspace } : {}),
      ...(input.reviewDailyGoal !== undefined ? { reviewDailyGoal: input.reviewDailyGoal } : {}),
      ...(input.reviewIntervalDays !== undefined ? { reviewIntervalDays: input.reviewIntervalDays } : {}),
    };
    return this.value;
  }
}
const preferences = new FakePreferenceRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const reviewService = new ReviewService(reviewRepository, terms, encounters, captures, storage, 60, () => reviewRepository.now);
const termService = new TermService(terms);
const encounterService = new EncounterService(encounters, captures, terms);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), reviewService, termService, encounterService, preferenceRepository: preferences as unknown as PreferenceRepository, writeLog: () => {} });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple") });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); reviewRepository.reviews.length = 0; storage.reset();
  preferences.value = { defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7 };
});

async function seedEncounterForTerm(term: Awaited<ReturnType<typeof terms.create>>, recognition: "unknown" | "familiar" | "uncertain" | "known", captureSessionId?: string) {
  const capture = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}`, ...(captureSessionId ? { captureSessionId } : {}) });
  const stored = captures.captures.get(capture.id)!;
  if (stored.objectKey) storage.objects.set(stored.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
  const encounter = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: "ran into", meaningInContext: "bertemu", recognition, note: null });
  return { term, encounter, capture };
}

async function seedEncounter(recognition: "unknown" | "familiar" | "uncertain" | "known" = "uncertain", canonicalForm = "run into", captureSessionId?: string) {
  const term = await terms.create({ id: crypto.randomUUID(), canonicalForm, normalizedForm: canonicalForm.toLocaleLowerCase("en-US"), partOfSpeech: "", generalNote: null });
  return seedEncounterForTerm(term, recognition, captureSessionId);
}

describe("review API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/reviews/next")).status).toBe(401);
    expect((await app.request("/api/v1/reviews/next", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}/reviews`)).status).toBe(401);
    expect((await app.request("/api/v1/reviews/progress")).status).toBe(401);
  });

  test("reports today's reviews against the goal and the waiting queue", async () => {
    const fresh = await seedEncounter("uncertain", "fresh term");
    await seedEncounter("unknown", "rated term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: fresh.term.id, encounterId: fresh.encounter.id, recognition: "familiar", note: null });

    const response = await app.request("/api/v1/reviews/progress", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { today: number; goal: number; eligible: number; neverReviewed: number; progressPercent: number; goalMet: boolean };
    expect(body.today).toBe(1);
    expect(body.goal).toBe(60);
    expect(body.eligible).toBe(1);
    expect(body.neverReviewed).toBe(1);
    expect(body.progressPercent).toBe(2);
    expect(body.goalMet).toBe(false);
  });

  test("serves a random candidate without touching encounter history", async () => {
    const { encounter, capture } = await seedEncounter("uncertain");
    const stored = captures.captures.get(capture.id)!;
    captures.captures.set(capture.id, {
      ...stored,
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
      subtitleStartMs: 90_000,
      subtitleEndMs: 91_500,
    });
    const response = await app.request("/api/v1/reviews/next?recognition=uncertain,familiar", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as { candidate: { term: { canonicalForm: string }; encounter: { id: string; capture: { imageUrl: string | null; sourceUrl: string | null; subtitleStartMs: number | null; subtitleEndMs: number | null } } } | null };
    expect(body.candidate?.term.canonicalForm).toBe("run into");
    expect(body.candidate?.encounter.capture.imageUrl).toContain("ttl=60");
    expect(body.candidate?.encounter.capture).toMatchObject({
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
      subtitleStartMs: 90_000,
      subtitleEndMs: 91_500,
    });
    expect(encounters.encounters.get(encounter.id)?.recognition).toBe("uncertain");
  });

  test("includes the term's general note and other recorded senses in a candidate", async () => {
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "run into",
      normalizedForm: "run into",
      partOfSpeech: "verb",
      generalNote: "Usually means meeting by chance.",
    });
    const current = await seedEncounterForTerm(term, "uncertain");
    const other = await seedEncounterForTerm(term, "uncertain");
    await encounters.update(other.encounter.id, { meaningInContext: "menabrak" });

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      candidate: {
        term: { generalNote: string | null };
        encounter: { id: string };
        otherEncounters: Array<{ meaningInContext: string | null }>;
      };
    };
    expect(body.candidate.term.generalNote).toBe("Usually means meeting by chance.");
    expect(body.candidate.encounter.id).toBe(current.encounter.id);
    expect(body.candidate.otherEncounters).toEqual([{ meaningInContext: "menabrak" }]);
  });

  test("returns the capture translation with a candidate", async () => {
    const seeded = await seedEncounter("uncertain");
    await captures.update(seeded.capture.id, { translation: "**Bertemu** tanpa sengaja." });

    const response = await app.request("/api/v1/reviews/next?recognition=uncertain", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      candidate: { encounter: { capture: { translation: string | null } } } | null;
    };
    expect(body.candidate?.encounter.capture.translation).toBe("**Bertemu** tanpa sengaja.");
  });

  test("opens a review candidate on the frame its encounter came from", async () => {
    const seeded = await seedEncounter("uncertain");
    const primaryFrameId = crypto.randomUUID();
    const secondFrameId = crypto.randomUUID();
    const secondObjectKey = `frames/${secondFrameId}.webp`;
    storage.objects.set(secondObjectKey, { bytes: new Uint8Array([9]), metadata: { contentType: "image/webp" } });
    captures.frames.set(seeded.capture.id, [
      {
        id: primaryFrameId,
        isPrimary: true,
        sourceCaptureId: seeded.capture.id,
        objectKey: seeded.capture.objectKey,
        originalFilename: "display.webp",
        mimeType: "image/webp",
        byteSize: 20,
        width: 100,
        height: 100,
        mediaVersion: 1,
        subtitleStartMs: 3_000,
        subtitleEndMs: 4_000,
        contextText: "Target line.",
        sourceUrl: null,
      },
      {
        id: secondFrameId,
        isPrimary: false,
        sourceCaptureId: "source-capture",
        objectKey: secondObjectKey,
        originalFilename: "second.webp",
        mimeType: "image/webp",
        byteSize: 9,
        width: 100,
        height: 100,
        mediaVersion: 1,
        subtitleStartMs: 1_000,
        subtitleEndMs: 2_000,
        contextText: "I ran into an old friend.",
        sourceUrl: null,
      },
    ]);
    encounters.encounters.set(seeded.encounter.id, {
      ...encounters.encounters.get(seeded.encounter.id)!,
      captureMediaId: secondFrameId,
    });

    const response = await app.request("/api/v1/reviews/next?recognition=uncertain", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      candidate: {
        encounter: {
          frameId: string | null;
          capture: { frames: Array<{ id: string; imageUrl: string | null }> };
        };
      } | null;
    };

    expect(body.candidate?.encounter.frameId).toBe(secondFrameId);
    expect(body.candidate?.encounter.capture.frames.map((frame) => frame.id)).toEqual([secondFrameId, primaryFrameId]);
    expect(body.candidate?.encounter.capture.frames.every((frame) => frame.imageUrl !== null)).toBeTrue();
  });

  test("chooses the review candidate's frame with encounter context for legacy links", async () => {
    const seeded = await seedEncounter("uncertain", "shared word");
    const primaryFrameId = crypto.randomUUID();
    const secondFrameId = crypto.randomUUID();
    const frame = (id: string, isPrimary: boolean, objectKey: string, contextText: string) => ({
      id,
      isPrimary,
      sourceCaptureId: id,
      objectKey,
      originalFilename: `${id}.webp`,
      mimeType: "image/webp",
      byteSize: 20,
      width: 100,
      height: 100,
      mediaVersion: 1,
      subtitleStartMs: isPrimary ? 2_000 : 1_000,
      subtitleEndMs: isPrimary ? 3_000 : 2_000,
      contextText,
      sourceUrl: null,
    });
    const primaryObjectKey = `primary-${crypto.randomUUID()}.webp`;
    const secondObjectKey = `second-${crypto.randomUUID()}.webp`;
    storage.objects.set(primaryObjectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    storage.objects.set(secondObjectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    captures.frames.set(seeded.capture.id, [
      frame(primaryFrameId, true, primaryObjectKey, "The shared word appears first."),
      frame(secondFrameId, false, secondObjectKey, "The shared word appears second."),
    ]);
    const [threadItem] = (await captures.saveThreadItems(seeded.capture.id, [
      { text: "The shared word appears second." },
    ]))!;
    const storedEncounter = encounters.encounters.get(seeded.encounter.id)!;
    encounters.encounters.set(storedEncounter.id, {
      ...storedEncounter,
      surfaceForm: "shared word",
      threadItemId: threadItem!.id,
    });

    const response = await app.request("/api/v1/reviews/next?recognition=uncertain", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      candidate: { encounter: { frameId: string | null } } | null;
    };
    expect(body.candidate?.encounter.frameId).toBe(secondFrameId);
  });

  test("excludes terms seen in the current session and terms still inside their review spacing", async () => {
    const recent = await seedEncounter("uncertain", "recent term");
    const seen = await seedEncounter("uncertain", "seen term");
    const available = await seedEncounter("uncertain", "available term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: recent.term.id, encounterId: recent.encounter.id, recognition: "known", note: null });

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: [seen.term.id], queue: "waiting" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ candidate: { term: { id: available.term.id } }, reason: null });
  });

  test("limits review candidates to terms encountered in the requested Session", async () => {
    const sessionId = crypto.randomUUID();
    await seedEncounter("uncertain", "outside term");
    const inside = await seedEncounter("uncertain", "inside term", sessionId);

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: sessionId }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      candidate: { term: { id: inside.term.id }, encounter: { id: inside.encounter.id } },
      reason: null,
    });
  });

  test("uses the latest recognition and encounter inside the requested Session", async () => {
    const sessionA = crypto.randomUUID();
    const sessionB = crypto.randomUUID();
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "", generalNote: null });
    const insideA = await seedEncounterForTerm(term, "unknown", sessionA);
    insideA.encounter.createdAt = new Date("2026-09-20T10:00:00.000Z");
    const insideB = await seedEncounterForTerm(term, "known", sessionB);
    insideB.encounter.createdAt = new Date("2026-09-21T10:00:00.000Z");

    const scoped = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["unknown"], captureSessionId: sessionA }),
    });
    expect(await scoped.json()).toMatchObject({
      candidate: { term: { id: term.id }, encounter: { id: insideA.encounter.id, recognition: "unknown" } },
      reason: null,
    });

    const latestOutsideScope = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["known"], captureSessionId: sessionA }),
    });
    expect(await latestOutsideScope.json()).toEqual({ candidate: null, reason: "no_matches" });
  });

  test("applies the recent-review cooldown inside a Session unless the all queue is used", async () => {
    const sessionId = crypto.randomUUID();
    const term = await seedEncounter("uncertain", "session term", sessionId);
    await reviewRepository.create({ id: crypto.randomUUID(), termId: term.term.id, encounterId: term.encounter.id, recognition: "known", note: null });

    const blocked = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: sessionId, queue: "waiting" }),
    });
    expect(await blocked.json()).toEqual({ candidate: null, reason: "all_recent" });

    const included = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: sessionId, queue: "all" }),
    });
    expect(await included.json()).toMatchObject({ candidate: { term: { id: term.term.id } }, reason: null });
  });

  test("serves only never-reviewed terms in the never queue", async () => {
    const reviewed = await seedEncounter("uncertain", "reviewed term");
    const fresh = await seedEncounter("uncertain", "fresh term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: reviewed.term.id, encounterId: reviewed.encounter.id, recognition: "known", note: null, createdAt: new Date(reviewRepository.now.getTime() - 30 * 24 * 60 * 60 * 1_000) });

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], queue: "never" }),
    });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: fresh.term.id } }, reason: null });
  });

  test("explains when the never queue has no unreviewed terms left", async () => {
    const reviewed = await seedEncounter("uncertain", "reviewed term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: reviewed.term.id, encounterId: reviewed.encounter.id, recognition: "known", note: null, createdAt: new Date(reviewRepository.now.getTime() - 30 * 24 * 60 * 60 * 1_000) });

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], queue: "never" }),
    });
    expect(await response.json()).toEqual({ candidate: null, reason: "no_never_reviewed" });
  });

  test("scopes the never queue to a Session", async () => {
    const sessionId = crypto.randomUUID();
    const inside = await seedEncounter("uncertain", "inside term", sessionId);
    const reviewedInside = await seedEncounter("uncertain", "reviewed inside", sessionId);
    await seedEncounter("uncertain", "outside term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: reviewedInside.term.id, encounterId: reviewedInside.encounter.id, recognition: "known", note: null });

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: sessionId, queue: "never" }),
    });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: inside.term.id } }, reason: null });
  });

  test("reports an empty requested Session without leaking other terms", async () => {
    await seedEncounter("uncertain", "other term");

    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: crypto.randomUUID() }),
    });
    expect(await response.json()).toEqual({ candidate: null, reason: "no_rated_encounters" });
  });

  test("rejects a malformed capture session id", async () => {
    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], captureSessionId: "not-a-uuid" }),
    });
    expect(response.status).toBe(400);
  });

  test("walks a stable seeded shuffle instead of redrawing every card", async () => {
    const first = await seedEncounter("uncertain", "alpha term");
    const second = await seedEncounter("uncertain", "beta term");
    const third = await seedEncounter("uncertain", "gamma term");
    const seed = "shuffle-seed-one";
    const expectedOrder = [first.term.id, second.term.id, third.term.id]
      .sort((left, right) => reviewSeedKey(seed, left).localeCompare(reviewSeedKey(seed, right)) || (left < right ? -1 : 1));

    const seen: string[] = [];
    for (const expectedTermId of expectedOrder) {
      const response = await app.request("/api/v1/reviews/next", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: seen, queue: "waiting", seed }),
      });
      expect(response.status).toBe(200);
      const body = await response.json() as { candidate: { term: { id: string } } | null; reason: string | null };
      expect(body.candidate?.term.id).toBe(expectedTermId);
      expect(body.reason).toBeNull();
      seen.push(expectedTermId);
    }

    const exhausted = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: seen, queue: "waiting", seed }),
    });
    expect(await exhausted.json()).toEqual({ candidate: null, reason: "all_seen" });
  });

  test("reshuffles the review order with a different seed", async () => {
    const first = await seedEncounter("uncertain", "alpha term");
    const second = await seedEncounter("uncertain", "beta term");
    const third = await seedEncounter("uncertain", "gamma term");
    const termIds = [first.term.id, second.term.id, third.term.id];
    const firstFor = (seed: string) => [...termIds]
      .sort((left, right) => reviewSeedKey(seed, left).localeCompare(reviewSeedKey(seed, right)) || (left < right ? -1 : 1))[0]!;
    const seedA = "reshuffle-a";
    let seedB = "reshuffle-b";
    for (let attempt = 2; firstFor(seedB) === firstFor(seedA); attempt += 1) seedB = `reshuffle-${attempt}`;

    for (const [seed, expectedTermId] of [[seedA, firstFor(seedA)], [seedB, firstFor(seedB)]] as const) {
      const response = await app.request("/api/v1/reviews/next", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: [], queue: "waiting", seed }),
      });
      expect(await response.json()).toMatchObject({ candidate: { term: { id: expectedTermId } }, reason: null });
    }
    expect(firstFor(seedB)).not.toBe(firstFor(seedA));
  });

  test("picks the same encounter for a term when the seed repeats", async () => {
    const term = await terms.create({ id: crypto.randomUUID(), canonicalForm: "seeded encounters", normalizedForm: "seeded encounters", partOfSpeech: "", generalNote: null });
    const capture = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}` });
    const stored = captures.captures.get(capture.id)!;
    if (stored.objectKey) storage.objects.set(stored.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    const first = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: "one", meaningInContext: "satu", recognition: "uncertain", note: null });
    const second = await encounters.create({ id: crypto.randomUUID(), captureId: capture.id, termId: term.id, surfaceForm: "two", meaningInContext: "dua", recognition: "uncertain", note: null });
    const seed = "encounter-seed";
    const expectedEncounterId = [first.id, second.id]
      .sort((left, right) => reviewSeedKey(seed, left).localeCompare(reviewSeedKey(seed, right)) || (left < right ? -1 : 1))[0]!;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await app.request("/api/v1/reviews/next", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: [], queue: "waiting", seed }),
      });
      expect(await response.json()).toMatchObject({ candidate: { term: { id: term.id }, encounter: { id: expectedEncounterId } } });
    }
  });

  test("rejects malformed review seeds", async () => {
    for (const seed of ["", "x".repeat(101)]) {
      const response = await app.request("/api/v1/reviews/next", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ seed }),
      });
      expect(response.status).toBe(400);
    }
  });

  test("rejects malformed POST candidate requests", async () => {
    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ excludedTermIds: ["not-a-uuid"], queue: "sometimes" }),
    });
    expect(response.status).toBe(400);

    const bogusFilter = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["bogus"] }),
    });
    expect(bogusFilter.status).toBe(400);
  });

  test("applies recognition filters to POST candidate requests", async () => {
    await seedEncounter("known", "known term");
    const uncertain = await seedEncounter("uncertain", "uncertain term");
    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"] }),
    });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: uncertain.term.id } }, reason: null });
  });

  test("explains when a recognition filter has no matching rated term", async () => {
    await seedEncounter("known", "known term");
    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"] }),
    });
    expect(await response.json()).toEqual({ candidate: null, reason: "no_matches" });
  });

  test("allows a term again at the exact seven-day boundary", async () => {
    const available = await seedEncounter("uncertain", "old review");
    await reviewRepository.create({
      id: crypto.randomUUID(),
      termId: available.term.id,
      encounterId: available.encounter.id,
      recognition: "known",
      note: null,
      createdAt: new Date(reviewRepository.now.getTime() - 7 * 24 * 60 * 60 * 1_000),
    });

    const response = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: [], excludedTermIds: [], queue: "waiting" }) });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: available.term.id } }, reason: null });
  });

  test("honors a shorter custom review spacing for progress and candidates", async () => {
    const term = await seedEncounter("uncertain", "spaced term");
    await reviewRepository.create({
      id: crypto.randomUUID(),
      termId: term.term.id,
      encounterId: term.encounter.id,
      recognition: "known",
      note: null,
      createdAt: new Date(reviewRepository.now.getTime() - 2 * 24 * 60 * 60 * 1_000),
    });

    const defaultProgress = await app.request("/api/v1/reviews/progress", { headers: { cookie } });
    expect(await defaultProgress.json()).toMatchObject({ eligible: 0, intervalDays: 7 });

    preferences.value = { ...preferences.value, reviewIntervalDays: 1 };

    const shortenedProgress = await app.request("/api/v1/reviews/progress", { headers: { cookie } });
    expect(await shortenedProgress.json()).toMatchObject({ eligible: 1, intervalDays: 1 });

    const response = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: ["uncertain"] }) });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: term.term.id } }, reason: null });
  });

  test("honors a longer custom review spacing and its exact boundary", async () => {
    const stillResting = await seedEncounter("uncertain", "resting term");
    const ready = await seedEncounter("uncertain", "ready term");
    const daysAgo = (days: number) => new Date(reviewRepository.now.getTime() - days * 24 * 60 * 60 * 1_000);
    await reviewRepository.create({ id: crypto.randomUUID(), termId: stillResting.term.id, encounterId: stillResting.encounter.id, recognition: "known", note: null, createdAt: daysAgo(9) });
    await reviewRepository.create({ id: crypto.randomUUID(), termId: ready.term.id, encounterId: ready.encounter.id, recognition: "known", note: null, createdAt: daysAgo(14) });
    preferences.value = { ...preferences.value, reviewIntervalDays: 14 };

    const progress = await app.request("/api/v1/reviews/progress", { headers: { cookie } });
    expect(await progress.json()).toMatchObject({ eligible: 1, intervalDays: 14 });

    const response = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: [stillResting.term.id] }) });
    expect(await response.json()).toMatchObject({ candidate: { term: { id: ready.term.id } }, reason: null });

    const blocked = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ recognition: ["uncertain"], excludedTermIds: [ready.term.id] }) });
    expect(await blocked.json()).toEqual({ candidate: null, reason: "all_recent" });
  });

  test("applies the recent-review cooldown to the legacy GET endpoint", async () => {
    const recent = await seedEncounter("uncertain", "recent term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: recent.term.id, encounterId: recent.encounter.id, recognition: "known", note: null });
    const response = await app.request("/api/v1/reviews/next?recognition=uncertain", { headers: { cookie } });
    expect(await response.json()).toEqual({ candidate: null });
  });

  test("explains a recent-review cooldown without overriding session exclusions", async () => {
    const recent = await seedEncounter("uncertain", "recent term");
    const seen = await seedEncounter("uncertain", "seen term");
    await reviewRepository.create({ id: crypto.randomUUID(), termId: recent.term.id, encounterId: recent.encounter.id, recognition: "known", note: null });
    const request = { recognition: ["uncertain"], excludedTermIds: [seen.term.id], queue: "waiting" };
    const blocked = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(request) });
    expect(await blocked.json()).toEqual({ candidate: null, reason: "all_recent" });

    const included = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ ...request, queue: "all" }) });
    expect(await included.json()).toMatchObject({ candidate: { term: { id: recent.term.id } }, reason: null });
  });

  test("reports when every matching term has already been seen in the session", async () => {
    const { term } = await seedEncounter("uncertain");
    const response = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ excludedTermIds: [term.id] }),
    });
    expect(await response.json()).toEqual({ candidate: null, reason: "all_seen" });
  });

  test("serves unknown encounters as review candidates", async () => {
    const { term, encounter } = await seedEncounter("unknown");
    const legacy = await app.request("/api/v1/reviews/next", { headers: { cookie } });
    expect(await legacy.json()).toMatchObject({ candidate: { term: { id: term.id }, encounter: { id: encounter.id, recognition: "unknown" } } });

    const detailed = await app.request("/api/v1/reviews/next", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    expect(await detailed.json()).toMatchObject({ candidate: { term: { id: term.id } }, reason: null });
  });

  test("filters unknown encounters separately from other recognition values", async () => {
    const fresh = await seedEncounter("unknown", "fresh term");
    const known = await seedEncounter("known", "known term");

    const onlyUnknown = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["unknown"] }),
    });
    expect(await onlyUnknown.json()).toMatchObject({ candidate: { term: { id: fresh.term.id }, encounter: { recognition: "unknown" } }, reason: null });

    const onlyKnown = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["known"] }),
    });
    expect(await onlyKnown.json()).toMatchObject({ candidate: { term: { id: known.term.id } }, reason: null });

    const noUncertain = await app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ recognition: ["uncertain"] }),
    });
    expect(await noUncertain.json()).toEqual({ candidate: null, reason: "no_matches" });
  });

  test("treats the newest encounter as the term's review state", async () => {
    const registerStorage = (captureId: string) => {
      const stored = captures.captures.get(captureId)!;
      if (stored.objectKey) storage.objects.set(stored.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
    };
    const seedTerm = async (canonicalForm: string) => {
      const term = await terms.create({ id: crypto.randomUUID(), canonicalForm, normalizedForm: canonicalForm, partOfSpeech: "", generalNote: null });
      const capture = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: `display-${crypto.randomUUID()}.webp`, originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: `hash-${crypto.randomUUID()}` });
      registerStorage(capture.id);
      return { term, capture };
    };

    const staleRated = await seedTerm("unknown then known term");
    const olderRated = await encounters.create({ id: crypto.randomUUID(), captureId: staleRated.capture.id, termId: staleRated.term.id, surfaceForm: "old", meaningInContext: "lama", recognition: "known", note: null });
    const newerUnknown = await encounters.create({ id: crypto.randomUUID(), captureId: staleRated.capture.id, termId: staleRated.term.id, surfaceForm: "new", meaningInContext: "baru", recognition: "unknown", note: null });
    encounters.encounters.get(olderRated.id)!.createdAt = new Date("2026-09-20T10:00:00.000Z");
    encounters.encounters.get(newerUnknown.id)!.createdAt = new Date("2026-09-21T10:00:00.000Z");

    const newerRated = await seedTerm("newer rated term");
    const olderUnknown = await encounters.create({ id: crypto.randomUUID(), captureId: newerRated.capture.id, termId: newerRated.term.id, surfaceForm: "old", meaningInContext: "lama", recognition: "unknown", note: null });
    const fresherRated = await encounters.create({ id: crypto.randomUUID(), captureId: newerRated.capture.id, termId: newerRated.term.id, surfaceForm: "new", meaningInContext: "baru", recognition: "familiar", note: null });
    encounters.encounters.get(olderUnknown.id)!.createdAt = new Date("2026-09-20T10:00:00.000Z");
    encounters.encounters.get(fresherRated.id)!.createdAt = new Date("2026-09-21T10:00:00.000Z");

    const request = (body: unknown) => app.request("/api/v1/reviews/next", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    const unknown = await request({ recognition: ["unknown"] });
    expect(await unknown.json()).toMatchObject({ candidate: { term: { id: staleRated.term.id }, encounter: { id: newerUnknown.id, recognition: "unknown" } }, reason: null });

    const rated = await request({ recognition: ["familiar"] });
    expect(await rated.json()).toMatchObject({ candidate: { term: { id: newerRated.term.id }, encounter: { id: fresherRated.id, recognition: "familiar" } }, reason: null });

    const staleFilter = await request({ recognition: ["known"] });
    expect(await staleFilter.json()).toEqual({ candidate: null, reason: "no_matches" });
  });

  test("records reviews separately from encounters", async () => {
    const { term, encounter } = await seedEncounter("uncertain");
    const created = await app.request(`/api/v1/terms/${term.id}/reviews`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ encounterId: encounter.id, recognition: "familiar", note: "Still shaky." }) });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ review: { recognition: "familiar", note: "Still shaky." } });
    expect(encounters.encounters.get(encounter.id)?.recognition).toBe("uncertain");

    const listed = await app.request(`/api/v1/terms/${term.id}/reviews`, { headers: { cookie } });
    expect(await listed.json()).toMatchObject({
      term: { id: term.id, canonicalForm: "run into", partOfSpeech: "" },
      reviews: [{ recognition: "familiar" }],
    });

    const emptyTerm = await terms.create({ id: crypto.randomUUID(), canonicalForm: "empty term", normalizedForm: "empty term", partOfSpeech: "noun", generalNote: null });
    const emptyListed = await app.request(`/api/v1/terms/${emptyTerm.id}/reviews`, { headers: { cookie } });
    expect(await emptyListed.json()).toEqual({
      term: { id: emptyTerm.id, canonicalForm: "empty term", partOfSpeech: "noun" },
      reviews: [],
    });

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

import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import * as schema from "../../src/db/schema";
import { DrizzleEncounterRepository } from "../../src/modules/encounters/encounter.repository";
import { DrizzleReviewRepository } from "../../src/modules/reviews/review.repository";
import { ReviewService } from "../../src/modules/reviews/review.service";
import { DrizzleTermRepository } from "../../src/modules/terms/term.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("builds review candidates from the latest encounter and review state", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleReviewRepository(db);
  const storage = new FakeObjectStorage();
  const service = new ReviewService(
    repository,
    new DrizzleTermRepository(db),
    new DrizzleEncounterRepository(db),
    storage,
    60,
    () => new Date("2026-09-24T10:00:00.000Z"),
  );
  const now = new Date("2026-09-24T10:00:00.000Z");
  const ids = {
    recentCapture: crypto.randomUUID(),
    availableCapture: crypto.randomUUID(),
    oldCapture: crypto.randomUUID(),
    freshCapture: crypto.randomUUID(),
    recentTerm: crypto.randomUUID(),
    availableTerm: crypto.randomUUID(),
    oldTerm: crypto.randomUUID(),
    freshTerm: crypto.randomUUID(),
    recentEncounter: crypto.randomUUID(),
    availableEncounter: crypto.randomUUID(),
    availableUnratedEncounter: crypto.randomUUID(),
    oldEncounter: crypto.randomUUID(),
    freshEncounter: crypto.randomUUID(),
    recentReview: crypto.randomUUID(),
    oldReview: crypto.randomUUID(),
  } as const;

  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
    await db.insert(schema.captures).values([
      { id: ids.recentCapture, kind: "image", objectKey: `review-candidate/${ids.recentCapture}.webp`, contentHash: `review-candidate-${ids.recentCapture}` },
      { id: ids.availableCapture, kind: "image", objectKey: `review-candidate/${ids.availableCapture}.webp`, contentHash: `review-candidate-${ids.availableCapture}` },
      { id: ids.oldCapture, kind: "image", objectKey: `review-candidate/${ids.oldCapture}.webp`, contentHash: `review-candidate-${ids.oldCapture}` },
      { id: ids.freshCapture, kind: "image", objectKey: `review-candidate/${ids.freshCapture}.webp`, contentHash: `review-candidate-${ids.freshCapture}` },
    ]);
    for (const captureId of [ids.recentCapture, ids.availableCapture, ids.oldCapture, ids.freshCapture]) {
      const capture = await db.select().from(schema.captures).where(inArray(schema.captures.id, [captureId])).then(rows => rows[0]!);
      await storage.put(capture.objectKey!, new Uint8Array(), { contentType: "image/webp" });
    }
    await db.insert(schema.terms).values([
      { id: ids.recentTerm, canonicalForm: "recent term", normalizedForm: "recent term" },
      { id: ids.availableTerm, canonicalForm: "available term", normalizedForm: "available term" },
      { id: ids.oldTerm, canonicalForm: "old term", normalizedForm: "old term" },
      { id: ids.freshTerm, canonicalForm: "fresh term", normalizedForm: "fresh term" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.recentEncounter, captureId: ids.recentCapture, termId: ids.recentTerm, recognition: "known", createdAt: now },
      { id: ids.availableEncounter, captureId: ids.availableCapture, termId: ids.availableTerm, recognition: "familiar", createdAt: now },
      { id: ids.availableUnratedEncounter, captureId: ids.availableCapture, termId: ids.availableTerm, recognition: "unknown", createdAt: new Date(now.getTime() - 1_000) },
      { id: ids.oldEncounter, captureId: ids.oldCapture, termId: ids.oldTerm, recognition: "uncertain", createdAt: now },
      { id: ids.freshEncounter, captureId: ids.freshCapture, termId: ids.freshTerm, recognition: "unknown", createdAt: now },
    ]);
    await db.insert(schema.termReviews).values([
      { id: ids.recentReview, termId: ids.recentTerm, encounterId: ids.recentEncounter, recognition: "known", createdAt: new Date(now.getTime() - 60 * 60 * 1_000) },
      { id: ids.oldReview, termId: ids.oldTerm, encounterId: ids.oldEncounter, recognition: "known", createdAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1_000) },
    ]);

    const states = await repository.listReviewableTerms();
    expect(states.find(state => state.termId === ids.recentTerm)).toMatchObject({ recognition: "known", lastReviewedAt: new Date(now.getTime() - 60 * 60 * 1_000) });
    expect(states.find(state => state.termId === ids.availableTerm)).toMatchObject({ recognition: "familiar", lastReviewedAt: null });
    expect(states.find(state => state.termId === ids.oldTerm)).toMatchObject({ recognition: "uncertain", lastReviewedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1_000) });
    expect(states.find(state => state.termId === ids.freshTerm)).toMatchObject({ recognition: "unknown", lastReviewedAt: null });

    const fixtureTermIds: string[] = [ids.recentTerm, ids.availableTerm, ids.oldTerm, ids.freshTerm];
    const unrelatedTermIds = states.map(state => state.termId).filter(termId => !fixtureTermIds.includes(termId));

    expect((await service.next({ recognitions: ["known"], excludedTermIds: unrelatedTermIds })).reason).toBe("all_recent");
    expect((await service.next({ recognitions: ["known"], includeRecent: true, excludedTermIds: unrelatedTermIds })).candidate?.term.id).toBe(ids.recentTerm);
    const available = await service.next({ recognitions: ["familiar"], excludedTermIds: unrelatedTermIds });
    expect(available.candidate?.term.id).toBe(ids.availableTerm);
    expect(available.candidate?.encounter.recognition).toBe("familiar");
    expect((await service.next({ recognitions: ["uncertain"], excludedTermIds: unrelatedTermIds })).candidate?.term.id).toBe(ids.oldTerm);
    const fresh = await service.next({ recognitions: ["unknown"], excludedTermIds: unrelatedTermIds });
    expect(fresh.candidate?.term.id).toBe(ids.freshTerm);
    expect(fresh.candidate?.encounter.recognition).toBe("unknown");
    expect((await service.next({ recognitions: ["familiar"], excludedTermIds: [ids.availableTerm, ...unrelatedTermIds] })).reason).toBe("all_seen");
  } finally {
    await db.delete(schema.termReviews).where(inArray(schema.termReviews.id, [ids.recentReview, ids.oldReview]));
    await db.delete(schema.encounters).where(inArray(schema.encounters.id, [ids.recentEncounter, ids.availableEncounter, ids.availableUnratedEncounter, ids.oldEncounter, ids.freshEncounter]));
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.recentCapture, ids.availableCapture, ids.oldCapture, ids.freshCapture]));
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.recentTerm, ids.availableTerm, ids.oldTerm, ids.freshTerm]));
    await client.close();
  }
});

integrationTest("breaks recognition ties by encounter id when timestamps match", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleReviewRepository(db);
  const now = new Date("2026-09-24T10:00:00.000Z");
  const ids = {
    capture: crypto.randomUUID(),
    term: crypto.randomUUID(),
    earlierEncounter: "11111111-1111-4111-8111-111111111111",
    laterEncounter: "11111111-1111-4111-8111-111111111112",
  } as const;

  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
    await db.insert(schema.captures).values([
      { id: ids.capture, kind: "image", objectKey: `review-candidate/${ids.capture}.webp`, contentHash: `review-candidate-tie-${ids.capture}` },
    ]);
    await db.insert(schema.terms).values([
      { id: ids.term, canonicalForm: "tie term", normalizedForm: "tie term" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.earlierEncounter, captureId: ids.capture, termId: ids.term, recognition: "known", createdAt: now },
      { id: ids.laterEncounter, captureId: ids.capture, termId: ids.term, recognition: "familiar", createdAt: now },
    ]);

    const states = await repository.listReviewableTerms();
    expect(states.find(state => state.termId === ids.term)).toMatchObject({ recognition: "familiar", lastReviewedAt: null });
  } finally {
    await db.delete(schema.encounters).where(inArray(schema.encounters.id, [ids.earlierEncounter, ids.laterEncounter]));
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.capture]));
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.term]));
    await client.close();
  }
});

integrationTest("scopes review candidates to one capture session", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleReviewRepository(db);
  const storage = new FakeObjectStorage();
  const service = new ReviewService(
    repository,
    new DrizzleTermRepository(db),
    new DrizzleEncounterRepository(db),
    storage,
    60,
    () => new Date("2026-09-24T10:00:00.000Z"),
  );
  const now = new Date("2026-09-24T10:00:00.000Z");
  const ids = {
    session: crypto.randomUUID(),
    otherSession: crypto.randomUUID(),
    insideCapture: crypto.randomUUID(),
    outsideCapture: crypto.randomUUID(),
    insideTerm: crypto.randomUUID(),
    outsideTerm: crypto.randomUUID(),
    earlierInsideEncounter: crypto.randomUUID(),
    latestInsideEncounter: crypto.randomUUID(),
    outsideEncounter: crypto.randomUUID(),
  } as const;

  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
    await db.insert(schema.captureSessions).values([
      { id: ids.session, name: "Inside Session" },
      { id: ids.otherSession, name: "Other Session" },
    ]);
    await db.insert(schema.captures).values([
      { id: ids.insideCapture, kind: "image", objectKey: `review-candidate/${ids.insideCapture}.webp`, contentHash: `review-candidate-scope-${ids.insideCapture}`, captureSessionId: ids.session },
      { id: ids.outsideCapture, kind: "image", objectKey: `review-candidate/${ids.outsideCapture}.webp`, contentHash: `review-candidate-scope-${ids.outsideCapture}`, captureSessionId: ids.otherSession },
    ]);
    for (const captureId of [ids.insideCapture, ids.outsideCapture]) {
      const capture = await db.select().from(schema.captures).where(inArray(schema.captures.id, [captureId])).then(rows => rows[0]!);
      await storage.put(capture.objectKey!, new Uint8Array(), { contentType: "image/webp" });
    }
    await db.insert(schema.terms).values([
      { id: ids.insideTerm, canonicalForm: "inside term", normalizedForm: "inside term" },
      { id: ids.outsideTerm, canonicalForm: "outside term", normalizedForm: "outside term" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.earlierInsideEncounter, captureId: ids.insideCapture, termId: ids.insideTerm, recognition: "unknown", createdAt: new Date(now.getTime() - 2_000) },
      { id: ids.latestInsideEncounter, captureId: ids.insideCapture, termId: ids.insideTerm, recognition: "uncertain", createdAt: now },
      { id: ids.outsideEncounter, captureId: ids.outsideCapture, termId: ids.outsideTerm, recognition: "known", createdAt: now },
    ]);

    const states = await repository.listReviewableTerms({ captureSessionId: ids.session });
    expect(states.find(state => state.termId === ids.insideTerm)).toMatchObject({ recognition: "uncertain", lastReviewedAt: null });
    expect(states.some(state => state.termId === ids.outsideTerm)).toBe(false);

    const unavailableTermIds = (await repository.listReviewableTerms())
      .map(state => state.termId)
      .filter(termId => termId !== ids.insideTerm);
    const candidate = await service.next({ recognitions: ["uncertain"], captureSessionId: ids.session, excludedTermIds: unavailableTermIds });
    expect(candidate.candidate?.term.id).toBe(ids.insideTerm);
    expect(candidate.candidate?.encounter.id).toBe(ids.latestInsideEncounter);
    expect(candidate.candidate?.encounter.recognition).toBe("uncertain");
    expect((await service.next({ recognitions: ["known"], captureSessionId: ids.session, excludedTermIds: unavailableTermIds })).reason).toBe("no_matches");
  } finally {
    await db.delete(schema.encounters).where(inArray(schema.encounters.id, [ids.earlierInsideEncounter, ids.latestInsideEncounter, ids.outsideEncounter]));
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.insideCapture, ids.outsideCapture]));
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.insideTerm, ids.outsideTerm]));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, [ids.session, ids.otherSession]));
    await client.close();
  }
});

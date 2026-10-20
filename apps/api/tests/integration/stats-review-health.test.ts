import { expect, test } from "bun:test";
import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DAY_MS, startOfAppDay } from "../../src/lib/app-day";
import { DrizzleEncounterRepository } from "../../src/modules/encounters/encounter.repository";
import { DrizzleReviewRepository } from "../../src/modules/reviews/review.repository";
import { ReviewService } from "../../src/modules/reviews/review.service";
import { DrizzleStatsRepository } from "../../src/modules/stats/stats.repository";
import { StatsService } from "../../src/modules/stats/stats.service";
import { DrizzleTermRepository } from "../../src/modules/terms/term.repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("aggregates the review queue, pace, spacing, and leakage", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  // A fixed midday anchor keeps the 72-hour boundary and the WIB day bucket
  // independent of when the suite runs.
  const now = new Date();
  now.setUTCHours(12, 0, 0, 0);
  const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1_000);
  const fourDaysAgo = new Date(now.getTime() - 4 * 24 * 60 * 60 * 1_000);
  const tenSecondsBefore = new Date(now.getTime() - 10 * 1_000);

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const reviewRepository = new DrizzleReviewRepository(db);
  const stats = new StatsService(new DrizzleStatsRepository(db));
  const reviews = new ReviewService(
    reviewRepository,
    new DrizzleTermRepository(db),
    new DrizzleEncounterRepository(db),
    new FakeObjectStorage(),
    60,
    () => now,
  );

  const ids = {
    capture: crypto.randomUUID(),
    neverTerm: crypto.randomUUID(),
    restingTerm: crypto.randomUUID(),
    staleTerm: crypto.randomUUID(),
    repeatedTerm: crypto.randomUUID(),
    neverEncounter: crypto.randomUUID(),
    restingEncounter: crypto.randomUUID(),
    staleEncounter: crypto.randomUUID(),
    repeatedEncounter: crypto.randomUUID(),
    restingReview: crypto.randomUUID(),
    staleReview: crypto.randomUUID(),
    repeatedReviewFirst: crypto.randomUUID(),
    repeatedReviewSecond: crypto.randomUUID(),
  } as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });

    const before = await stats.reviewHealth(60, now);
    const progressBefore = await reviews.progress(60, now);

    await db.insert(schema.captures).values({
      id: ids.capture,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.capture}/display.webp`,
      thumbnailObjectKey: `captures/test/${ids.capture}/thumbnail.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${ids.capture}`,
      uploadedAt: fourDaysAgo,
      curatedAt: fourDaysAgo,
    });
    await db.insert(schema.terms).values([
      { id: ids.neverTerm, canonicalForm: "never reviewed", normalizedForm: "never reviewed", partOfSpeech: "" },
      { id: ids.restingTerm, canonicalForm: "resting", normalizedForm: "resting", partOfSpeech: "" },
      { id: ids.staleTerm, canonicalForm: "stale", normalizedForm: "stale", partOfSpeech: "" },
      { id: ids.repeatedTerm, canonicalForm: "repeated", normalizedForm: "repeated", partOfSpeech: "" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.neverEncounter, captureId: ids.capture, termId: ids.neverTerm, recognition: "unknown", createdAt: fourDaysAgo, updatedAt: fourDaysAgo },
      { id: ids.restingEncounter, captureId: ids.capture, termId: ids.restingTerm, recognition: "unknown", createdAt: fourDaysAgo, updatedAt: fourDaysAgo },
      { id: ids.staleEncounter, captureId: ids.capture, termId: ids.staleTerm, recognition: "familiar", createdAt: fourDaysAgo, updatedAt: fourDaysAgo },
      { id: ids.repeatedEncounter, captureId: ids.capture, termId: ids.repeatedTerm, recognition: "uncertain", createdAt: fourDaysAgo, updatedAt: fourDaysAgo },
    ]);
    await db.insert(schema.termReviews).values([
      { id: ids.restingReview, termId: ids.restingTerm, encounterId: ids.restingEncounter, recognition: "familiar", createdAt: tenMinutesAgo },
      { id: ids.staleReview, termId: ids.staleTerm, encounterId: ids.staleEncounter, recognition: "familiar", createdAt: fourDaysAgo },
      { id: ids.repeatedReviewFirst, termId: ids.repeatedTerm, encounterId: ids.repeatedEncounter, recognition: "familiar", createdAt: tenSecondsBefore },
      { id: ids.repeatedReviewSecond, termId: ids.repeatedTerm, encounterId: ids.repeatedEncounter, recognition: "known", createdAt: now },
    ]);

    const after = await stats.reviewHealth(60, now);

    expect(after.queue.reviewable - before.queue.reviewable).toBe(4);
    expect(after.queue.neverReviewed - before.queue.neverReviewed).toBe(1);
    expect(after.queue.inCooldown - before.queue.inCooldown).toBe(2);
    expect(after.queue.eligible - before.queue.eligible).toBe(2);
    expect(after.queue.eligibleByRecognition.unknown - before.queue.eligibleByRecognition.unknown).toBe(1);
    expect(after.queue.eligibleByRecognition.familiar - before.queue.eligibleByRecognition.familiar).toBe(1);

    expect(after.spacing.termsReviewedOnce - before.spacing.termsReviewedOnce).toBe(2);
    expect(after.spacing.termsReviewedTwiceOrMore - before.spacing.termsReviewedTwiceOrMore).toBe(1);
    expect(after.spacing.medianRepeatIntervalDays).not.toBeNull();
    expect(after.spacing.medianFirstReviewLatencyHours).not.toBeNull();

    expect(after.leakage.sameDayRepeats - before.leakage.sameDayRepeats).toBe(1);
    expect(after.leakage.sameSittingRepeats - before.leakage.sameSittingRepeats).toBe(1);
    expect(after.leakage.medianSecondsPerReview).not.toBeNull();

    const progressAfter = await reviews.progress(60, now);
    expect(progressAfter.today - progressBefore.today).toBe(3);
    expect(progressAfter.eligible - progressBefore.eligible).toBe(2);
    expect(progressAfter.neverReviewed - progressBefore.neverReviewed).toBe(1);
    expect(progressAfter.goal).toBe(60);
  } finally {
    await client`delete from term_reviews where id in (${ids.restingReview}, ${ids.staleReview}, ${ids.repeatedReviewFirst}, ${ids.repeatedReviewSecond})`;
    await client`delete from encounters where id in (${ids.neverEncounter}, ${ids.restingEncounter}, ${ids.staleEncounter}, ${ids.repeatedEncounter})`;
    await client`delete from terms where id in (${ids.neverTerm}, ${ids.restingTerm}, ${ids.staleTerm}, ${ids.repeatedTerm})`;
    await client`delete from captures where id = ${ids.capture}`;
    await client.close();
  }
});

integrationTest("counts same-day repeats on the WIB calendar instead of the UTC calendar", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  const now = new Date();
  now.setUTCHours(12, 0, 0, 0);

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const stats = new StatsService(new DrizzleStatsRepository(db));

  const ids = {
    capture: crypto.randomUUID(),
    term: crypto.randomUUID(),
    encounter: crypto.randomUUID(),
    firstReview: crypto.randomUUID(),
    secondReview: crypto.randomUUID(),
  } as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });

    const before = await stats.reviewHealth(60, now);

    // Midnight WIB is 17:00 UTC the previous day. These two reviews are on
    // different UTC dates but on the same WIB date.
    const wibDayStart = startOfAppDay(now).getTime() - DAY_MS;
    const firstAt = new Date(wibDayStart + 1 * 60 * 60 * 1_000);
    const secondAt = new Date(wibDayStart + 23 * 60 * 60 * 1_000);

    await db.insert(schema.captures).values({
      id: ids.capture,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.capture}/display.webp`,
      thumbnailObjectKey: `captures/test/${ids.capture}/thumbnail.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${ids.capture}`,
    });
    await db.insert(schema.terms).values({
      id: ids.term,
      canonicalForm: "wib boundary",
      normalizedForm: "wib boundary",
      partOfSpeech: "",
    });
    await db.insert(schema.encounters).values({
      id: ids.encounter,
      captureId: ids.capture,
      termId: ids.term,
      recognition: "unknown",
      createdAt: new Date(wibDayStart - DAY_MS),
    });
    await db.insert(schema.termReviews).values([
      { id: ids.firstReview, termId: ids.term, encounterId: ids.encounter, recognition: "familiar", createdAt: firstAt },
      { id: ids.secondReview, termId: ids.term, encounterId: ids.encounter, recognition: "known", createdAt: secondAt },
    ]);

    const after = await stats.reviewHealth(60, now);
    expect(after.leakage.sameDayRepeats - before.leakage.sameDayRepeats).toBe(1);
  } finally {
    await client`delete from term_reviews where id in (${ids.firstReview}, ${ids.secondReview})`;
    await client`delete from encounters where id = ${ids.encounter}`;
    await client`delete from terms where id = ${ids.term}`;
    await client`delete from captures where id = ${ids.capture}`;
    await client.close();
  }
});

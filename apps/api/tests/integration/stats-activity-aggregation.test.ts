import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DAY_MS, startOfAppDay, toAppDateString } from "../../src/lib/app-day";
import { DrizzleStatsRepository } from "../../src/modules/stats/stats.repository";
import { StatsService } from "../../src/modules/stats/stats.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("aggregates terms and reviews into WIB activity buckets", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleStatsRepository(db);
  const service = new StatsService(repository);

  const now = new Date();
  const today = startOfAppDay(now);
  const yesterday = new Date(today.getTime() - DAY_MS);
  const todayKey = toAppDateString(today);
  const yesterdayKey = toAppDateString(yesterday);

  const ids = {
    captureYesterday: "30000000-0000-4000-8000-000000000001",
    captureToday: "30000000-0000-4000-8000-000000000002",
    termYesterday: "30000000-0000-4000-8000-000000000003",
    termToday: "30000000-0000-4000-8000-000000000004",
    encounterYesterday: "30000000-0000-4000-8000-000000000005",
    encounterToday: "30000000-0000-4000-8000-000000000006",
    reviewYesterday: "30000000-0000-4000-8000-000000000007",
    reviewToday: "30000000-0000-4000-8000-000000000008",
  } as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });

    const before = await service.activity({ days: 7 }, now);

    await db.insert(schema.captures).values([
      {
        id: ids.captureYesterday,
        kind: "image",
        textContent: null,
        objectKey: `captures/test/${ids.captureYesterday}/display.webp`,
        thumbnailObjectKey: `captures/test/${ids.captureYesterday}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${ids.captureYesterday}`,
        uploadedAt: yesterday,
        curatedAt: yesterday,
      },
      {
        id: ids.captureToday,
        kind: "image",
        textContent: null,
        objectKey: `captures/test/${ids.captureToday}/display.webp`,
        thumbnailObjectKey: `captures/test/${ids.captureToday}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${ids.captureToday}`,
        uploadedAt: today,
        curatedAt: null,
      },
    ]);
    await db.insert(schema.terms).values([
      { id: ids.termYesterday, canonicalForm: "activity yesterday", normalizedForm: "activity yesterday", partOfSpeech: "", createdAt: yesterday },
      { id: ids.termToday, canonicalForm: "activity today", normalizedForm: "activity today", partOfSpeech: "", createdAt: today },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.encounterYesterday, captureId: ids.captureYesterday, termId: ids.termYesterday, createdAt: yesterday },
      { id: ids.encounterToday, captureId: ids.captureToday, termId: ids.termToday, createdAt: today },
    ]);
    await db.insert(schema.termReviews).values([
      { id: ids.reviewYesterday, termId: ids.termYesterday, encounterId: ids.encounterYesterday, recognition: "familiar", createdAt: yesterday },
      { id: ids.reviewToday, termId: ids.termToday, encounterId: ids.encounterToday, recognition: "known", createdAt: today },
    ]);

    const summary = await service.activity({ days: 7 }, now);
    expect({
      captures: summary.totals.captures - before.totals.captures,
      curated: summary.totals.curated - before.totals.curated,
      terms: summary.totals.terms - before.totals.terms,
      encounters: summary.totals.encounters - before.totals.encounters,
      reviews: summary.totals.reviews - before.totals.reviews,
    }).toEqual({ captures: 2, curated: 1, terms: 2, encounters: 2, reviews: 2 });
    expect(await repository.activityYears()).toContain(Number(todayKey.slice(0, 4)));
    const yesterdayBucket = summary.buckets.find((bucket) => bucket.date === yesterdayKey)!;
    const todayBucket = summary.buckets.find((bucket) => bucket.date === todayKey)!;
    expect(yesterdayBucket.captures).toBeGreaterThanOrEqual(1);
    expect(yesterdayBucket.curated).toBeGreaterThanOrEqual(1);
    expect(yesterdayBucket.terms).toBeGreaterThanOrEqual(1);
    expect(yesterdayBucket.encounters).toBeGreaterThanOrEqual(1);
    expect(yesterdayBucket.reviews).toBeGreaterThanOrEqual(1);
    expect(todayBucket.captures).toBeGreaterThanOrEqual(1);
    expect(todayBucket.terms).toBeGreaterThanOrEqual(1);
    expect(todayBucket.encounters).toBeGreaterThanOrEqual(1);
    expect(todayBucket.reviews).toBeGreaterThanOrEqual(1);
  } finally {
    await db.delete(schema.termReviews).where(inArray(schema.termReviews.id, [ids.reviewYesterday, ids.reviewToday]));
    await db.delete(schema.encounters).where(inArray(schema.encounters.id, [ids.encounterYesterday, ids.encounterToday]));
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.captureYesterday, ids.captureToday]));
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.termYesterday, ids.termToday]));
    await client.close();
  }
});

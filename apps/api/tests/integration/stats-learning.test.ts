import { expect, test } from "bun:test";
import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { startOfAppDay, toAppDateString } from "../../src/lib/app-day";
import { DrizzleStatsRepository } from "../../src/modules/stats/stats.repository";
import { StatsService } from "../../src/modules/stats/stats.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("aggregates the weekly recap, forecast, movement, and hours", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");

  const now = new Date();
  now.setUTCHours(12, 0, 0, 0);
  const todayStart = startOfAppDay(now);
  const hour = (value: number) => new Date(todayStart.getTime() + value * 60 * 60 * 1_000);
  const daysAgo = (value: number, atHour: number) => new Date(hour(atHour).getTime() - value * 24 * 60 * 60 * 1_000);

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const service = new StatsService(new DrizzleStatsRepository(db));

  const ids = {
    capture: crypto.randomUUID(),
    termA: crypto.randomUUID(),
    termB: crypto.randomUUID(),
    termC: crypto.randomUUID(),
    termD: crypto.randomUUID(),
    termE: crypto.randomUUID(),
    encA: crypto.randomUUID(),
    encB: crypto.randomUUID(),
    encC: crypto.randomUUID(),
    encD: crypto.randomUUID(),
    encE: crypto.randomUUID(),
    a1: crypto.randomUUID(),
    a2: crypto.randomUUID(),
    b1: crypto.randomUUID(),
    b2: crypto.randomUUID(),
    c1: crypto.randomUUID(),
    d1: crypto.randomUUID(),
  } as const;

  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });

    const before = await service.learning(now);

    await db.insert(schema.captures).values({
      id: ids.capture,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.capture}/display.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${ids.capture}`,
      uploadedAt: daysAgo(3, 9),
      curatedAt: daysAgo(3, 9),
    });
    await db.insert(schema.terms).values([
      { id: ids.termA, canonicalForm: "climbed up", normalizedForm: "climbed up", partOfSpeech: "" },
      { id: ids.termB, canonicalForm: "slipped down", normalizedForm: "slipped down", partOfSpeech: "" },
      { id: ids.termC, canonicalForm: "due tomorrow", normalizedForm: "due tomorrow", partOfSpeech: "" },
      { id: ids.termD, canonicalForm: "already overdue", normalizedForm: "already overdue", partOfSpeech: "" },
      { id: ids.termE, canonicalForm: "never reviewed", normalizedForm: "never reviewed", partOfSpeech: "" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.encA, captureId: ids.capture, termId: ids.termA, recognition: "familiar", createdAt: daysAgo(3, 9) },
      { id: ids.encB, captureId: ids.capture, termId: ids.termB, recognition: "known", createdAt: daysAgo(3, 9) },
      { id: ids.encC, captureId: ids.capture, termId: ids.termC, recognition: "familiar", createdAt: daysAgo(3, 9) },
      { id: ids.encD, captureId: ids.capture, termId: ids.termD, recognition: "uncertain", createdAt: daysAgo(3, 9) },
      { id: ids.encE, captureId: ids.capture, termId: ids.termE, recognition: "unknown", createdAt: daysAgo(3, 9) },
    ]);
    await db.insert(schema.termReviews).values([
      { id: ids.a1, termId: ids.termA, encounterId: ids.encA, recognition: "familiar", createdAt: hour(10) },
      { id: ids.a2, termId: ids.termA, encounterId: ids.encA, recognition: "known", createdAt: hour(11) },
      { id: ids.b1, termId: ids.termB, encounterId: ids.encB, recognition: "known", createdAt: daysAgo(1, 10) },
      { id: ids.b2, termId: ids.termB, encounterId: ids.encB, recognition: "familiar", createdAt: daysAgo(1, 11) },
      { id: ids.c1, termId: ids.termC, encounterId: ids.encC, recognition: "familiar", createdAt: daysAgo(2, 10) },
      { id: ids.d1, termId: ids.termD, encounterId: ids.encD, recognition: "uncertain", createdAt: daysAgo(3, 10) },
    ]);

    const after = await service.learning(now);

    // Weekly recap: today's seven reviews and four flat moves are always in the current week.
    const todayKey = toAppDateString(now);
    const todayIndex = after.recap.current.days.findIndex((day) => day.date === todayKey);
    const beforeToday = before.recap.current.days.find((day) => day.date === todayKey);
    expect(todayIndex).toBeGreaterThanOrEqual(0);
    expect((after.recap.current.days[todayIndex]?.reviews ?? 0) - (beforeToday?.reviews ?? 0)).toBe(7);
    expect((after.recap.current.totals.up - before.recap.current.totals.up)).toBe(1);
    expect((after.recap.current.totals.flat - before.recap.current.totals.flat)).toBe(4);
    expect(after.recap.current.days).toHaveLength(7);
    expect(after.recap.previous.days).toHaveLength(7);

    // Streak covers today back to three days ago.
    expect(after.streak.current).toBeGreaterThanOrEqual(4);
    expect(after.streak.longest).toBeGreaterThanOrEqual(4);
    expect(after.streak.lastActiveDate).toBe(todayKey);

    // Forecast: tomorrow, in two days, and two terms in three days.
    const forecastDelta = (index: number) => after.forecast.days[index]!.due - before.forecast.days[index]!.due;
    expect(after.forecast.neverReviewed - before.forecast.neverReviewed).toBe(1);
    expect(after.forecast.overdue - before.forecast.overdue).toBe(1);
    expect(after.forecast.dueToday - before.forecast.dueToday).toBe(0);
    expect(forecastDelta(1)).toBe(1);
    expect(forecastDelta(2)).toBe(1);
    expect(forecastDelta(3)).toBe(2);
    expect(after.forecast.readyNow - before.forecast.readyNow).toBe(2);

    // Movement matrix deltas.
    expect(after.movement.matrix.familiar.known - before.movement.matrix.familiar.known).toBe(1);
    expect(after.movement.matrix.known.familiar - before.movement.matrix.known.familiar).toBe(1);
    expect(after.movement.matrix.familiar.familiar - before.movement.matrix.familiar.familiar).toBe(4);
    expect(after.movement.allTime.up - before.movement.allTime.up).toBe(1);
    expect(after.movement.allTime.down - before.movement.allTime.down).toBe(1);
    expect(after.movement.allTime.gainedKnown - before.movement.allTime.gainedKnown).toBe(1);
    expect(after.movement.allTime.lostKnown - before.movement.allTime.lostKnown).toBe(1);
    expect(after.movement.weeks).toHaveLength(8);

    // Hour-of-day buckets: four reviews at 10:00, two at 11:00.
    const hourDelta = (value: number) => after.hours[value]!.reviews - before.hours[value]!.reviews;
    expect(hourDelta(10)).toBe(4);
    expect(hourDelta(11)).toBe(2);
  } finally {
    await client`delete from term_reviews where term_id in (${ids.termA}, ${ids.termB}, ${ids.termC}, ${ids.termD})`;
    await client`delete from encounters where id in (${ids.encA}, ${ids.encB}, ${ids.encC}, ${ids.encD}, ${ids.encE})`;
    await client`delete from terms where id in (${ids.termA}, ${ids.termB}, ${ids.termC}, ${ids.termD}, ${ids.termE})`;
    await client`delete from captures where id = ${ids.capture}`;
    await client.close();
  }
});

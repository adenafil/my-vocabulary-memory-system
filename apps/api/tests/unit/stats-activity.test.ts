import { describe, expect, test } from "bun:test";
import { StatsService } from "../../src/modules/stats/stats.service";
import type { ActivityCounts, StatsRepository } from "../../src/modules/stats/stats.repository";

function createRepository(counts: ActivityCounts, years: number[] = []): StatsRepository {
  return {
    countTerms: async () => 0,
    termAggregates: async () => [],
    getTermListRevision: async () => 0,
    listTermPage: async () => [],
    ratedEncounters: async () => [],
    ratedEncountersForTerms: async () => [],
    latestEncountersForTerms: async () => [],
    activityCounts: async () => counts,
    activityYears: async () => years,
    reviewQueueSnapshot: async () => ({ reviewable: 0, neverReviewed: 0, inCooldown: 0, eligible: 0, eligibleByRecognition: { unknown: 0, familiar: 0, uncertain: 0, known: 0 } }),
    reviewPace: async () => ({ reviewsTotal: 0, reviewsToday: 0, reviewsLast7Days: 0, reviewsLast30Days: 0, activeDaysLast30Days: 0, termsLast7Days: 0, termsLast30Days: 0 }),
    reviewSpacing: async () => ({ medianRepeatIntervalDays: null, medianFirstReviewLatencyHours: null, termsReviewedOnce: 0, termsReviewedTwiceOrMore: 0 }),
    reviewLeakage: async (_sittingGapMinutes: number) => ({ sameDayRepeats: 0, sameSittingRepeats: 0, medianSecondsPerReview: null }),
    recapCounts: async () => ({ reviews: [], reviewTerms: [], newTerms: [], captures: [], curated: [], encounters: [], known: [], transitions: [], sessions: [] }),
    streakRuns: async () => [],
    dueForecast: async () => ({ neverReviewed: 0, overdue: 0, dueToday: 0, days: [] }),
    recognitionTransitions: async () => [],
    weeklyTransitions: async () => [],
    reviewHours: async () => [],
    troubleTerms: async () => [],
  };
}

const emptyCounts: ActivityCounts = { captures: [], curated: [], terms: [], encounters: [], reviews: [] };

describe("recent activity summary", () => {
  test("zero-fills inactive days across all five metrics", async () => {
    const service = new StatsService(createRepository(emptyCounts));
    const summary = await service.activity({ days: 7 }, new Date("2026-09-19T12:00:00Z"));
    expect(summary.days).toBe(7);
    expect(summary.startDate).toBe("2026-09-13");
    expect(summary.endDate).toBe("2026-09-19");
    expect(summary.buckets).toHaveLength(7);
    expect(summary.totals).toEqual({ captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 });
    for (const bucket of summary.buckets) {
      expect(bucket).toEqual({ date: expect.any(String), captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 });
    }
  });

  test("assigns WIB midnight boundaries to the correct day", async () => {
    const service = new StatsService(createRepository({
      captures: [{ day: "2026-09-19", count: 1 }],
      curated: [{ day: "2026-09-18", count: 2 }],
      terms: [{ day: "2026-09-19", count: 1 }],
      encounters: [{ day: "2026-09-19", count: 3 }],
      reviews: [{ day: "2026-09-18", count: 1 }],
    }));
    // 18:00 UTC is already 01:00 WIB on the next calendar day.
    const summary = await service.activity({ days: 7 }, new Date("2026-09-18T18:00:00Z"));
    expect(summary.buckets.find((bucket) => bucket.date === "2026-09-19")).toEqual({ date: "2026-09-19", captures: 1, curated: 0, terms: 1, encounters: 3, reviews: 0 });
    expect(summary.buckets.find((bucket) => bucket.date === "2026-09-18")).toEqual({ date: "2026-09-18", captures: 0, curated: 2, terms: 0, encounters: 0, reviews: 1 });
    expect(summary.totals).toEqual({ captures: 1, curated: 2, terms: 1, encounters: 3, reviews: 1 });
  });

  test("counts a new term and its encounter as two independent recorded events", async () => {
    const service = new StatsService(createRepository({
      captures: [],
      curated: [],
      terms: [{ day: "2026-09-19", count: 1 }],
      encounters: [{ day: "2026-09-19", count: 1 }],
      reviews: [],
    }));
    const summary = await service.activity({ days: 7 }, new Date("2026-09-19T12:00:00Z"));
    const bucket = summary.buckets.find((row) => row.date === "2026-09-19");
    expect(bucket).toEqual({ date: "2026-09-19", captures: 0, curated: 0, terms: 1, encounters: 1, reviews: 0 });
    expect(summary.totals.terms).toBe(1);
    expect(summary.totals.encounters).toBe(1);
  });

  test("supports the 30-day window with the five-metric contract", async () => {
    const service = new StatsService(createRepository({ captures: [{ day: "2026-09-01", count: 4 }], curated: [], terms: [], encounters: [], reviews: [] }));
    const summary = await service.activity({ days: 30 }, new Date("2026-09-19T12:00:00Z"));
    expect(summary.buckets).toHaveLength(30);
    expect(summary.startDate).toBe("2026-08-21");
    expect(summary.endDate).toBe("2026-09-19");
    expect(summary.totals.captures).toBe(4);
    expect(Object.keys(summary.totals).sort()).toEqual(["captures", "curated", "encounters", "reviews", "terms"]);
  });

  test("supports an explicit inclusive date range across years", async () => {
    const service = new StatsService(createRepository({ captures: [{ day: "2025-12-31", count: 2 }], curated: [], terms: [], encounters: [], reviews: [] }));
    const summary = await service.activity({ start: "2025-12-30", end: "2026-01-02" }, new Date("2026-09-19T12:00:00Z"));
    expect(summary.days).toBe(4);
    expect(summary.startDate).toBe("2025-12-30");
    expect(summary.endDate).toBe("2026-01-02");
    expect(summary.buckets.map((bucket) => bucket.date)).toEqual(["2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02"]);
    expect(summary.totals.captures).toBe(2);
  });

  test("clamps a calendar year that is still in progress to today", async () => {
    const service = new StatsService(createRepository(emptyCounts));
    const summary = await service.activity({ start: "2026-01-01", end: "2026-12-31" }, new Date("2026-09-19T12:00:00Z"));
    expect(summary.startDate).toBe("2026-01-01");
    expect(summary.endDate).toBe("2026-09-19");
    expect(summary.buckets.at(-1)?.date).toBe("2026-09-19");
    expect(summary.days).toBe(262);
  });

  test("rejects a range that starts after it ends", async () => {
    const service = new StatsService(createRepository(emptyCounts));
    await expect(service.activity({ start: "2026-09-20", end: "2026-09-19" })).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });

  test("rejects a range that is entirely in the future", async () => {
    const service = new StatsService(createRepository(emptyCounts));
    await expect(service.activity({ start: "2026-12-01", end: "2026-12-31" }, new Date("2026-09-19T12:00:00Z"))).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });

  test("fills the year picker from the earliest recorded year to the current one", async () => {
    const service = new StatsService(createRepository(emptyCounts, [2024, 2026]));
    expect(await service.activityYears(new Date("2026-09-19T12:00:00Z"))).toEqual({ years: [2026, 2025, 2024] });
  });

  test("returns no years when the archive is empty", async () => {
    const service = new StatsService(createRepository(emptyCounts));
    expect(await service.activityYears(new Date("2026-09-19T12:00:00Z"))).toEqual({ years: [] });
  });
});

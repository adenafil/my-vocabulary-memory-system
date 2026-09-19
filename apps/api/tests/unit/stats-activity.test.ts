import { describe, expect, test } from "bun:test";
import { StatsService } from "../../src/modules/stats/stats.service";
import type { ActivityCounts, StatsRepository } from "../../src/modules/stats/stats.repository";
import type { CaptureStatus } from "../../src/modules/captures/capture.repository";

function createRepository(counts: ActivityCounts): StatsRepository {
  return {
    countCapturesByStatus: async () => ({ inbox: 0, in_progress: 0, curated: 0, archived: 0 }) as Record<CaptureStatus, number>,
    countTerms: async () => 0,
    countEncounters: async () => 0,
    termAggregates: async () => [],
    ratedEncounters: async () => [],
    countDistinctSources: async () => ({ titles: 0, types: 0 }),
    activityCounts: async () => counts,
  };
}

describe("curation activity summary", () => {
  test("zero-fills inactive days and totals only natural activity", async () => {
    const service = new StatsService(createRepository({ uploads: [], curated: [], encounters: [] }));
    const summary = await service.activity(7, new Date("2026-09-19T12:00:00Z"));
    expect(summary.days).toBe(7);
    expect(summary.startDate).toBe("2026-09-13");
    expect(summary.endDate).toBe("2026-09-19");
    expect(summary.buckets).toHaveLength(7);
    expect(summary.totals).toEqual({ uploads: 0, curated: 0, encounters: 0 });
    for (const bucket of summary.buckets) {
      expect(bucket).toEqual({ date: expect.any(String), uploads: 0, curated: 0, encounters: 0 });
    }
    expect(summary).not.toHaveProperty("reviews");
  });

  test("assigns UTC midnight boundaries to the correct day", async () => {
    const service = new StatsService(createRepository({
      uploads: [{ day: "2026-09-19", count: 1 }],
      curated: [{ day: "2026-09-18", count: 2 }],
      encounters: [{ day: "2026-09-19", count: 3 }],
    }));
    const summary = await service.activity(7, new Date("2026-09-19T00:00:00Z"));
    expect(summary.buckets.find((bucket) => bucket.date === "2026-09-19")).toEqual({ date: "2026-09-19", uploads: 1, curated: 0, encounters: 3 });
    expect(summary.buckets.find((bucket) => bucket.date === "2026-09-18")).toEqual({ date: "2026-09-18", uploads: 0, curated: 2, encounters: 0 });
    expect(summary.totals).toEqual({ uploads: 1, curated: 2, encounters: 3 });
  });

  test("supports the 30-day window without review metrics", async () => {
    const service = new StatsService(createRepository({ uploads: [{ day: "2026-09-01", count: 4 }], curated: [], encounters: [] }));
    const summary = await service.activity(30, new Date("2026-09-19T12:00:00Z"));
    expect(summary.buckets).toHaveLength(30);
    expect(summary.startDate).toBe("2026-08-21");
    expect(summary.endDate).toBe("2026-09-19");
    expect(summary.totals.uploads).toBe(4);
    expect(Object.keys(summary.totals).sort()).toEqual(["curated", "encounters", "uploads"]);
  });
});

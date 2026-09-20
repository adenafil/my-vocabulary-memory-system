import { describe, expect, test } from "bun:test";
import { hashSeededOrder, StatsService } from "../../src/modules/stats/stats.service";
import { statsTermsQuerySchema } from "../../src/modules/stats/stats.schemas";
import type { StatsRepository, TermAggregate } from "../../src/modules/stats/stats.repository";
import type { CaptureStatus } from "../../src/modules/captures/capture.repository";

function aggregate(overrides: Partial<TermAggregate> & { termId: string }): TermAggregate {
  return {
    canonicalForm: overrides.termId,
    normalizedForm: overrides.termId,
    partOfSpeech: "",
    encounterCount: 1,
    firstSeen: null,
    lastSeen: null,
    ...overrides,
  };
}

function createService(rows: TermAggregate[]) {
  const repository: StatsRepository = {
    countCapturesByStatus: async () => ({ inbox: 0, in_progress: 0, curated: 0, archived: 0 }) as Record<CaptureStatus, number>,
    countTerms: async () => rows.length,
    countEncounters: async () => rows.length,
    termAggregates: async () => rows,
    ratedEncounters: async () => [],
    countDistinctSources: async () => ({ titles: 0, types: 0 }),
    activityCounts: async () => ({ captures: [], curated: [], terms: [], encounters: [], reviews: [] }),
  };
  return new StatsService(repository);
}

describe("term stats random order", () => {
  test("replays the same seeded order and keeps every row exactly once", async () => {
    const rows = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((name) => aggregate({ termId: name }));
    const service = createService(rows);
    const first = await service.terms("random", 10, "seed-one");
    const second = await service.terms("random", 10, "seed-one");
    expect(first.map((row) => row.termId)).toEqual(second.map((row) => row.termId));
    expect([...first.map((row) => row.termId)].sort()).toEqual([...rows.map((row) => row.termId)].sort());
  });

  test("respects the limit and passes part of speech through", async () => {
    const service = createService([
      aggregate({ termId: "a", partOfSpeech: "verb" }),
      aggregate({ termId: "b", partOfSpeech: "" }),
      aggregate({ termId: "c", partOfSpeech: "noun" }),
    ]);
    const page = await service.terms("random", 2, "seed-one");
    expect(page).toHaveLength(2);
    for (const row of page) expect(row).toHaveProperty("partOfSpeech");
  });

  test("hashes each row deterministically", () => {
    expect(hashSeededOrder("seed-one", "alpha")).toBe(hashSeededOrder("seed-one", "alpha"));
    expect(hashSeededOrder("seed-one", "alpha")).not.toBe(hashSeededOrder("seed-two", "alpha"));
  });

  test("accepts the random sort with an optional seed", () => {
    expect(statsTermsQuerySchema.parse({ sort: "random", seed: "seed-one", limit: 10 }).sort).toBe("random");
    expect(statsTermsQuerySchema.parse({ sort: "random" }).seed).toBeUndefined();
    expect(() => statsTermsQuerySchema.parse({ sort: "sideways" })).toThrow();
  });
});

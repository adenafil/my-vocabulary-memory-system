import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { StatsService } from "../../src/modules/stats/stats.service";
import { statsTermsQuerySchema } from "../../src/modules/stats/stats.schemas";
import type { StatsRepository, TermAggregate, TermEncounterExcerpt, TermPageRow } from "../../src/modules/stats/stats.repository";
import { AppError } from "../../src/http/errors";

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

function md5(seed: string, termId: string): string {
  return createHash("md5").update(seed + termId).digest("hex");
}

function revisionOf(rows: TermAggregate[]): number {
  const fingerprint = JSON.stringify(
    [...rows]
      .sort((a, b) => a.termId.localeCompare(b.termId))
      .map((row) => [row.termId, row.canonicalForm, row.normalizedForm, row.partOfSpeech, row.encounterCount, row.firstSeen?.getTime() ?? null, row.lastSeen?.getTime() ?? null]),
  );
  return Number.parseInt(createHash("sha1").update(fingerprint).digest("hex").slice(0, 8), 16);
}

function createService(rows: TermAggregate[], options: { revisionReader?: () => number; countTermsReader?: () => number; latestEncounters?: TermEncounterExcerpt[] } = {}) {
  const repository: StatsRepository = {
    countTerms: async () => options.countTermsReader?.() ?? rows.length,
    termAggregates: async () => rows,
    getTermListRevision: async () => options.revisionReader?.() ?? revisionOf(rows),
    listTermPage: async (input) => {
      const seed = input.seed?.trim();
      if (input.sort === "random" && !seed) {
        throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
      }
      const withKeys: TermPageRow[] = rows.map((row) => ({
        ...row,
        ...(input.sort === "random" && seed ? { randomKey: md5(seed, row.termId) } : {}),
      }));
      const sorted = [...withKeys].sort((a, b) => {
        if (input.sort === "random") {
          return (a.randomKey ?? "").localeCompare(b.randomKey ?? "") || a.termId.localeCompare(b.termId);
        }
        if (input.sort === "recent") {
          const aTime = a.lastSeen?.getTime();
          const bTime = b.lastSeen?.getTime();
          if (aTime === undefined && bTime === undefined) {
            // Both null: tie-breakers only.
          } else if (aTime === undefined) {
            return 1;
          } else if (bTime === undefined) {
            return -1;
          } else if (aTime !== bTime) {
            return bTime - aTime;
          }
          return a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
        }
        if (input.sort === "alpha") {
          return a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
        }
        return b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm) || a.partOfSpeech.localeCompare(b.partOfSpeech) || a.termId.localeCompare(b.termId);
      });
      const cursor = input.cursor;
      const after = !cursor
        ? sorted
        : sorted.filter((row) => {
            if (input.sort === "frequent") {
              if (row.encounterCount !== cursor.encounterCount) return row.encounterCount < cursor.encounterCount!;
              if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
              if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
              return row.termId > cursor.termId;
            }
            if (input.sort === "recent") {
              const rowTime = row.lastSeen?.getTime() ?? null;
              // Normalize cursor.lastSeen which may be Date.
              const cursorDate = cursor.lastSeen instanceof Date ? cursor.lastSeen : cursor.lastSeen ? new Date(cursor.lastSeen as unknown as string) : null;
              const cursorMs = cursorDate?.getTime() ?? null;
              if (cursorMs === null) {
                if (rowTime !== null) return false;
                if (row.canonicalForm !== cursor.canonicalForm) return row.canonicalForm > cursor.canonicalForm!;
                if (row.partOfSpeech !== cursor.partOfSpeech) return row.partOfSpeech > cursor.partOfSpeech!;
                return row.termId > cursor.termId;
              }
              if (rowTime === null) return true;
              if (rowTime !== cursorMs) return rowTime < cursorMs;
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
    },
    ratedEncounters: async () => [],
    ratedEncountersForTerms: async () => [],
    latestEncountersForTerms: async (termIds) => (options.latestEncounters ?? []).filter((row) => termIds.includes(row.termId)),
    activityCounts: async () => ({ captures: [], curated: [], terms: [], encounters: [], reviews: [] }),
    activityYears: async () => [],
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
  return new StatsService(repository);
}

describe("term stats keyset pagination", () => {
  test("replays the same seeded random order and keeps every row exactly once", async () => {
    const rows = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((name) => aggregate({ termId: name }));
    const service = createService(rows);
    const first = await service.terms({ sort: "random", limit: 10, seed: "seed-one" });
    const second = await service.terms({ sort: "random", limit: 10, seed: "seed-one" });
    expect(first.terms.map((row) => row.termId)).toEqual(second.terms.map((row) => row.termId));
    expect([...first.terms.map((row) => row.termId)].sort()).toEqual([...rows.map((row) => row.termId)].sort());
    expect(first.total).toBe(rows.length);
    expect(first.nextCursor).toBeNull();
  });

  test("respects the limit and passes part of speech through", async () => {
    const service = createService([
      aggregate({ termId: "a", partOfSpeech: "verb" }),
      aggregate({ termId: "b", partOfSpeech: "" }),
      aggregate({ termId: "c", partOfSpeech: "noun" }),
    ]);
    const page = await service.terms({ sort: "random", limit: 2, seed: "seed-one" });
    expect(page.terms).toHaveLength(2);
    expect(page.total).toBe(3);
    expect(page.nextCursor).toBeTruthy();
    for (const row of page.terms) expect(row).toHaveProperty("partOfSpeech");
  });

  test("attaches the latest recorded meaning and encounter note to each term", async () => {
    const service = createService(
      [
        aggregate({ termId: "a", canonicalForm: "alpha" }),
        aggregate({ termId: "b", canonicalForm: "bravo" }),
        aggregate({ termId: "c", canonicalForm: "charlie" }),
      ],
      {
        latestEncounters: [
          { termId: "a", meaningInContext: "to stop doing something", note: "heard on a podcast" },
          { termId: "b", meaningInContext: null, note: "  saw it in a caption  " },
          { termId: "c", meaningInContext: "   ", note: "" },
        ],
      },
    );

    const page = await service.terms({ sort: "alpha", limit: 10 });

    expect(page.terms.find((row) => row.termId === "a")?.latestEncounter).toEqual({ meaningInContext: "to stop doing something", note: "heard on a podcast" });
    // Previewed text is trimmed.
    expect(page.terms.find((row) => row.termId === "b")?.latestEncounter).toEqual({ meaningInContext: null, note: "saw it in a caption" });
    // A fully blank excerpt carries no preview at all.
    expect(page.terms.find((row) => row.termId === "c")?.latestEncounter).toBeNull();
  });

  test("pages through a seeded random order without repeating rows", async () => {
    const rows = ["alpha", "bravo", "charlie", "delta", "echo"].map((name) => aggregate({ termId: name }));
    const service = createService(rows);
    const first = await service.terms({ sort: "random", limit: 2, seed: "seed-one" });
    expect(first.terms).toHaveLength(2);
    expect(first.total).toBe(5);
    expect(first.nextCursor).toBeTruthy();
    const second = await service.terms({ sort: "random", limit: 2, seed: "seed-one", cursor: first.nextCursor! });
    const third = await service.terms({ sort: "random", limit: 2, seed: "seed-one", cursor: second.nextCursor! });
    const seen = [...first.terms, ...second.terms, ...third.terms].map((row) => row.termId);
    expect(new Set(seen).size).toBe(5);
    expect(third.nextCursor).toBeNull();
  });

  test("pages through frequent order with a stable keyset cursor", async () => {
    const rows = [
      aggregate({ termId: "a", canonicalForm: "alpha", encounterCount: 3 }),
      aggregate({ termId: "b", canonicalForm: "bravo", encounterCount: 2 }),
      aggregate({ termId: "c", canonicalForm: "charlie", encounterCount: 2 }),
    ];
    const service = createService(rows);
    const first = await service.terms({ sort: "frequent", limit: 1 });
    expect(first.terms).toHaveLength(1);
    expect(first.total).toBe(3);
    expect(first.nextCursor).toBeTruthy();
    const second = await service.terms({ sort: "frequent", limit: 1, cursor: first.nextCursor! });
    const third = await service.terms({ sort: "frequent", limit: 1, cursor: second.nextCursor! });
    expect([...first.terms, ...second.terms, ...third.terms].map((row) => row.termId)).toEqual(["a", "b", "c"]);
    expect(third.nextCursor).toBeNull();
  });

  test("rejects a cursor from another sort order", async () => {
    const rows = ["alpha", "bravo"].map((name) => aggregate({ termId: name }));
    const service = createService(rows);
    const first = await service.terms({ sort: "alpha", limit: 1 });
    expect(first.nextCursor).toBeTruthy();
    await expect(service.terms({ sort: "frequent", limit: 1, cursor: first.nextCursor! })).rejects.toThrow();
  });

  test("requires a seed for random order", async () => {
    const service = createService([aggregate({ termId: "a" })]);
    await expect(service.terms({ sort: "random", limit: 10 })).rejects.toThrow();
  });

  test("rejects the next page when a term is added after the first page", async () => {
    const rows = [
      aggregate({ termId: "a", canonicalForm: "alpha" }),
      aggregate({ termId: "b", canonicalForm: "bravo" }),
    ];
    const service = createService(rows);
    const first = await service.terms({ sort: "alpha", limit: 1 });
    expect(first.nextCursor).toBeTruthy();
    rows.push(aggregate({ termId: "c", canonicalForm: "aardvark" }));
    const error = await service.terms({ sort: "alpha", limit: 1, cursor: first.nextCursor! }).catch((cause) => cause);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("TERM_LIST_CHANGED");
    expect((error as AppError).status).toBe(409);
  });

  test("rejects the next page when a rename moves an unseen term across an alpha cursor", async () => {
    const rows = [
      aggregate({ termId: "a", canonicalForm: "alpha" }),
      aggregate({ termId: "b", canonicalForm: "bravo" }),
      aggregate({ termId: "c", canonicalForm: "charlie" }),
    ];
    const service = createService(rows);
    const first = await service.terms({ sort: "alpha", limit: 1 });
    expect(first.terms.map((row) => row.termId)).toEqual(["a"]);
    // "charlie" moves before the cursor; silently continuing would skip it.
    rows.find((row) => row.termId === "c")!.canonicalForm = "aardvark";
    await expect(service.terms({ sort: "alpha", limit: 1, cursor: first.nextCursor! })).rejects.toThrow(
      expect.objectContaining({ code: "TERM_LIST_CHANGED" }),
    );
  });

  test("rejects the next page when an encounter change moves a term across a frequent cursor", async () => {
    const rows = [
      aggregate({ termId: "a", canonicalForm: "alpha", encounterCount: 3 }),
      aggregate({ termId: "b", canonicalForm: "bravo", encounterCount: 2 }),
      aggregate({ termId: "c", canonicalForm: "charlie", encounterCount: 1 }),
    ];
    const service = createService(rows);
    const first = await service.terms({ sort: "frequent", limit: 1 });
    expect(first.terms.map((row) => row.termId)).toEqual(["a"]);
    // Deleting "charlie"'s only encounter moves it below; continuing would repeat or skip rows.
    rows.find((row) => row.termId === "c")!.encounterCount = 0;
    await expect(service.terms({ sort: "frequent", limit: 1, cursor: first.nextCursor! })).rejects.toThrow(
      expect.objectContaining({ code: "TERM_LIST_CHANGED" }),
    );
  });

  test("retries a changed first-page read and only returns a stable revision", async () => {
    const revisions = [10, 11, 12, 12];
    const service = createService(
      [aggregate({ termId: "a", canonicalForm: "alpha" }), aggregate({ termId: "b", canonicalForm: "bravo" })],
      { revisionReader: () => revisions.shift() ?? 12 },
    );

    const page = await service.terms({ sort: "alpha", limit: 1 });

    expect(page.total).toBe(2);
    expect(page.terms.map((row) => row.termId)).toEqual(["a"]);
    const { decodeTermCursor } = await import("../../src/modules/stats/term-cursor");
    expect(decodeTermCursor(page.nextCursor!).revision).toBe(12);
  });

  test("returns 503 instead of returning a page after every revision check changes", async () => {
    let revision = 0;
    const service = createService(
      [aggregate({ termId: "a", canonicalForm: "alpha" })],
      { revisionReader: () => ++revision },
    );

    const error = await service.terms({ sort: "alpha", limit: 1 }).catch((cause) => cause);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("TERM_LIST_BUSY");
    expect((error as AppError).status).toBe(503);
  });

  test("checks revisions even when the first-page count is zero", async () => {
    let revision = 0;
    const service = createService([], {
      revisionReader: () => ++revision,
      countTermsReader: () => 0,
    });

    const error = await service.terms({ sort: "alpha", limit: 1 }).catch((cause) => cause);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("TERM_LIST_BUSY");
    expect((error as AppError).status).toBe(503);
  });

  test("rejects cursors without a revision", async () => {
    const { decodeTermCursor } = await import("../../src/modules/stats/term-cursor");
    const legacy = Buffer.from(JSON.stringify({ sort: "alpha", termId: "a", canonicalForm: "alpha", partOfSpeech: "" })).toString("base64url");
    expect(() => decodeTermCursor(legacy)).toThrow();
  });

  test("accepts the random sort with a seed and cursor", () => {
    expect(statsTermsQuerySchema.parse({ sort: "random", seed: "seed-one", limit: 10 }).sort).toBe("random");
    expect(statsTermsQuerySchema.parse({ sort: "random", seed: "seed-one" }).seed).toBe("seed-one");
    expect(statsTermsQuerySchema.parse({ sort: "alpha", limit: 1, cursor: "YQ" }).cursor).toBe("YQ");
    expect(() => statsTermsQuerySchema.parse({ sort: "sideways" })).toThrow();
  });
});

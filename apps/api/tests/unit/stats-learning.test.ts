import { describe, expect, test } from "bun:test";
import { StatsService } from "../../src/modules/stats/stats.service";
import type {
  ActivityCounts,
  DueForecastCounts,
  RecapCounts,
  RecognitionTransitionRow,
  ReviewHourRow,
  ReviewLeakageStats,
  ReviewPaceCounts,
  ReviewQueueSnapshot,
  ReviewSpacingStats,
  StatsRepository,
  StreakRun,
  TroubleTermRow,
  WeeklyTransitionRow,
} from "../../src/modules/stats/stats.repository";

const emptyActivity: ActivityCounts = { captures: [], curated: [], terms: [], encounters: [], reviews: [] };

function createService(overrides: {
  recap?: Partial<RecapCounts>;
  runs?: StreakRun[];
  forecast?: Partial<DueForecastCounts>;
  matrix?: RecognitionTransitionRow[];
  weekly?: WeeklyTransitionRow[];
  hours?: ReviewHourRow[];
  trouble?: TroubleTermRow[];
} = {}): StatsService {
  const queue: ReviewQueueSnapshot = {
    reviewable: 0,
    neverReviewed: 0,
    inCooldown: 0,
    eligible: 0,
    eligibleByRecognition: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
  };
  const pace: ReviewPaceCounts = {
    reviewsTotal: 0,
    reviewsToday: 0,
    reviewsLast7Days: 0,
    reviewsLast30Days: 0,
    activeDaysLast30Days: 0,
    termsLast7Days: 0,
    termsLast30Days: 0,
  };
  const spacing: ReviewSpacingStats = {
    medianRepeatIntervalDays: null,
    medianFirstReviewLatencyHours: null,
    termsReviewedOnce: 0,
    termsReviewedTwiceOrMore: 0,
  };
  const leakage: ReviewLeakageStats = {
    sameDayRepeats: 0,
    sameSittingRepeats: 0,
    medianSecondsPerReview: null,
  };
  const recap: RecapCounts = {
    reviews: [],
    reviewTerms: [],
    newTerms: [],
    captures: [],
    curated: [],
    encounters: [],
    known: [],
    transitions: [],
    sessions: [],
    ...overrides.recap,
  };
  const forecast: DueForecastCounts = {
    neverReviewed: 0,
    overdue: 0,
    dueToday: 0,
    days: [],
    ...overrides.forecast,
  };
  const repository: StatsRepository = {
    countTerms: async () => 0,
    termAggregates: async () => [],
    getTermListRevision: async () => 0,
    listTermPage: async () => [],
    ratedEncounters: async () => [],
    ratedEncountersForTerms: async () => [],
    latestEncountersForTerms: async () => [],
    activityCounts: async () => emptyActivity,
    activityYears: async () => [],
    reviewQueueSnapshot: async () => queue,
    reviewPace: async () => pace,
    reviewSpacing: async () => spacing,
    reviewLeakage: async () => leakage,
    recapCounts: async () => recap,
    streakRuns: async () => overrides.runs ?? [],
    dueForecast: async () => forecast,
    recognitionTransitions: async () => overrides.matrix ?? [],
    weeklyTransitions: async () => overrides.weekly ?? [],
    reviewHours: async () => overrides.hours ?? [],
    troubleTerms: async () => overrides.trouble ?? [],
  };
  return new StatsService(repository);
}

// Wednesday 19:00 WIB: the week runs Monday 19 Oct to Sunday 25 Oct.
const NOW = new Date("2026-10-21T12:00:00.000Z");

describe("learning recap", () => {
  test("buckets the current and previous WIB weeks", async () => {
    const service = createService({
      recap: {
        reviews: [{ day: "2026-10-19", count: 10 }, { day: "2026-10-20", count: 20 }, { day: "2026-10-12", count: 7 }],
        reviewTerms: [{ day: "2026-10-19", count: 9 }],
        newTerms: [{ day: "2026-10-19", count: 3 }],
        captures: [{ day: "2026-10-20", count: 5 }],
        curated: [{ day: "2026-10-20", count: 2 }],
        encounters: [{ day: "2026-10-19", count: 4 }],
        known: [{ day: "2026-10-20", count: 6 }],
        sessions: [{ day: "2026-10-19", count: 1 }, { day: "2026-10-20", count: 2 }],
        transitions: [{ day: "2026-10-20", up: 5, flat: 2, down: 1, gainedKnown: 3, lostKnown: 1 }],
      },
    });

    const learning = await service.learning(NOW);
    expect(learning.recap.current.startDate).toBe("2026-10-19");
    expect(learning.recap.current.endDate).toBe("2026-10-25");
    expect(learning.recap.current.daysElapsed).toBe(3);
    expect(learning.recap.current.days).toHaveLength(7);
    expect(learning.recap.current.days[0]).toEqual({
      date: "2026-10-19",
      reviews: 10,
      newTerms: 3,
      captures: 0,
      curated: 0,
      encounters: 4,
      sessions: 1,
      known: 0,
      up: 0,
      flat: 0,
      down: 0,
      gainedKnown: 0,
      lostKnown: 0,
    });
    expect(learning.recap.current.days[1]).toMatchObject({ reviews: 20, up: 5, flat: 2, down: 1, gainedKnown: 3, lostKnown: 1 });
    expect(learning.recap.current.days[6]).toMatchObject({ date: "2026-10-25", reviews: 0 });

    expect(learning.recap.current.totals).toMatchObject({
      reviews: 30,
      newTerms: 3,
      captures: 5,
      curated: 2,
      encounters: 4,
      sessions: 3,
      activeDays: 2,
      known: 6,
      up: 5,
      flat: 2,
      down: 1,
      gainedKnown: 3,
      lostKnown: 1,
    });

    expect(learning.recap.previous.startDate).toBe("2026-10-12");
    expect(learning.recap.previous.endDate).toBe("2026-10-18");
    expect(learning.recap.previous.totals.reviews).toBe(7);
    expect(learning.recap.previous.days).toHaveLength(7);
  });

  test("keeps a streak alive until the end of the day after the last review", async () => {
    const runs: StreakRun[] = [{ start: "2026-10-19", end: "2026-10-20", length: 2 }];
    const learning = await createService({ runs }).learning(NOW);
    expect(learning.streak).toEqual({ current: 2, longest: 2, activeDaysThisWeek: 0, lastActiveDate: "2026-10-20" });
  });

  test("drops the current streak once two full days have passed", async () => {
    const runs: StreakRun[] = [{ start: "2026-10-17", end: "2026-10-18", length: 2 }];
    const learning = await createService({ runs }).learning(NOW);
    expect(learning.streak.current).toBe(0);
    expect(learning.streak.longest).toBe(2);
  });

  test("zero-fills seven due days starting today", async () => {
    const learning = await createService({
      forecast: { neverReviewed: 5, overdue: 3, dueToday: 1, days: [{ day: "2026-10-21", count: 1 }, { day: "2026-10-22", count: 4 }] },
    }).learning(NOW);
    expect(learning.forecast.readyNow).toBe(8);
    expect(learning.forecast.dueToday).toBe(1);
    expect(learning.forecast.days).toHaveLength(7);
    expect(learning.forecast.days[0]).toEqual({ date: "2026-10-21", due: 1, isToday: true });
    expect(learning.forecast.days[1]).toEqual({ date: "2026-10-22", due: 4, isToday: false });
    expect(learning.forecast.days[6]).toEqual({ date: "2026-10-27", due: 0, isToday: false });
  });

  test("builds the matrix and summarizes moves by direction", async () => {
    const learning = await createService({
      matrix: [
        { previous: "unknown", next: "familiar", moves: 2 },
        { previous: "familiar", next: "known", moves: 3 },
        { previous: "known", next: "familiar", moves: 1 },
      ],
    }).learning(NOW);

    expect(learning.movement.matrix.unknown.familiar).toBe(2);
    expect(learning.movement.matrix.familiar.known).toBe(3);
    expect(learning.movement.matrix.known.familiar).toBe(1);
    expect(learning.movement.matrix.uncertain.uncertain).toBe(0);
    expect(learning.movement.allTime).toEqual({ up: 5, flat: 0, down: 1, net: 4, gainedKnown: 3, lostKnown: 1 });
  });

  test("fills eight trend weeks and marks the current one", async () => {
    const learning = await createService({
      weekly: [
        { weekStart: "2026-10-12", up: 2, flat: 1, down: 1, gainedKnown: 1, lostKnown: 0 },
        { weekStart: "2026-10-19", up: 5, flat: 2, down: 1, gainedKnown: 3, lostKnown: 1 },
      ],
    }).learning(NOW);

    expect(learning.movement.weeks).toHaveLength(8);
    expect(learning.movement.weeks[0]?.startDate).toBe("2026-08-31");
    expect(learning.movement.weeks[6]).toMatchObject({ startDate: "2026-10-12", up: 2, net: 1, isCurrent: false });
    expect(learning.movement.weeks[7]).toMatchObject({ startDate: "2026-10-19", up: 5, down: 1, net: 4, isCurrent: true });
  });

  test("fills all 24 review hours and maps stubborn terms", async () => {
    const learning = await createService({
      hours: [{ hour: 12, reviews: 5 }],
      trouble: [{
        termId: "term-1",
        canonicalForm: "ephemeral",
        partOfSpeech: "adjective",
        reviews: 7,
        latestRecognition: "familiar",
        lastReviewedAt: new Date("2026-10-20T05:00:00.000Z"),
      }],
    }).learning(NOW);

    expect(learning.hours).toHaveLength(24);
    expect(learning.hours[12]).toEqual({ hour: 12, reviews: 5 });
    expect(learning.hours[0]).toEqual({ hour: 0, reviews: 0 });
    expect(learning.trouble).toEqual([{
      term: { id: "term-1", canonicalForm: "ephemeral", partOfSpeech: "adjective" },
      reviews: 7,
      latestRecognition: "familiar",
      lastReviewedAt: "2026-10-20T05:00:00.000Z",
    }]);
  });
});

import { describe, expect, test } from "bun:test";
import { StatsService } from "../../src/modules/stats/stats.service";
import type {
  ActivityCounts,
  ReviewLeakageStats,
  ReviewPaceCounts,
  ReviewQueueSnapshot,
  ReviewSpacingStats,
  StatsRepository,
} from "../../src/modules/stats/stats.repository";

type Stub = {
  queue?: Partial<ReviewQueueSnapshot>;
  pace?: Partial<ReviewPaceCounts>;
  spacing?: Partial<ReviewSpacingStats>;
  leakage?: Partial<ReviewLeakageStats>;
};

const emptyActivity: ActivityCounts = { captures: [], curated: [], terms: [], encounters: [], reviews: [] };

function createService(stub: Stub = {}): StatsService {
  const queue: ReviewQueueSnapshot = {
    reviewable: 0,
    neverReviewed: 0,
    inCooldown: 0,
    eligible: 0,
    eligibleByRecognition: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
    ...stub.queue,
  };
  const pace: ReviewPaceCounts = {
    reviewsTotal: 0,
    reviewsToday: 0,
    reviewsLast7Days: 0,
    reviewsLast30Days: 0,
    activeDaysLast30Days: 0,
    termsLast7Days: 0,
    termsLast30Days: 0,
    ...stub.pace,
  };
  const spacing: ReviewSpacingStats = {
    medianRepeatIntervalDays: null,
    medianFirstReviewLatencyHours: null,
    termsReviewedOnce: 0,
    termsReviewedTwiceOrMore: 0,
    ...stub.spacing,
  };
  const leakage: ReviewLeakageStats = {
    sameDayRepeats: 0,
    sameSittingRepeats: 0,
    medianSecondsPerReview: null,
    ...stub.leakage,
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
    recapCounts: async () => ({ reviews: [], reviewTerms: [], newTerms: [], captures: [], curated: [], encounters: [], known: [], transitions: [], sessions: [] }),
    streakRuns: async () => [],
    dueForecast: async () => ({ neverReviewed: 0, overdue: 0, dueToday: 0, days: [] }),
    recognitionTransitions: async () => [],
    weeklyTransitions: async () => [],
    reviewHours: async () => [],
  };
  return new StatsService(repository);
}

const NOW = new Date("2026-10-20T12:00:00.000Z");

describe("review health projection", () => {
  test("derives queue turnover from the cooldown and the observed pace", async () => {
    const health = await createService({
      queue: { reviewable: 1108, neverReviewed: 700, eligible: 1011, inCooldown: 97 },
      pace: { reviewsLast7Days: 244, reviewsLast30Days: 349, activeDaysLast30Days: 10 },
    }).reviewHealth(60, 3, NOW);
    expect(health.pace.averagePerActiveDay).toBe(34.9);
    expect(health.projection.current.rate).toBe(34.9);
    expect(health.projection.current.turnaroundDays).toBe(28.7);
    const goal = health.projection.scenarios.find((scenario) => scenario.reviewsPerDay === 60);
    expect(goal?.turnaroundDays).toBe(15.5);
  });

  test("compares the current projection as a calendar-day rate, not an active-day rate", async () => {
    const health = await createService({
      queue: { reviewable: 300, neverReviewed: 300 },
      // 10 reviews/day over 7 days, but a 20/day average across 5 active days.
      pace: { reviewsLast7Days: 70, reviewsLast30Days: 100, activeDaysLast30Days: 5, termsLast7Days: 105 },
    }).reviewHealth(60, 3, NOW);
    expect(health.pace.averagePerActiveDay).toBe(20);
    expect(health.projection.current.rate).toBe(10);
    expect(health.projection.current.backlogDaysToClear).toBeNull();
  });

  test("never reports a negative turnover and reports null without a pace", async () => {
    const fast = await createService({
      queue: { reviewable: 60 },
      pace: { reviewsLast7Days: 300, reviewsLast30Days: 300, activeDaysLast30Days: 1 },
    }).reviewHealth(60, 3, NOW);
    expect(fast.projection.current.turnaroundDays).toBe(0);

    const idle = await createService({ queue: { reviewable: 60 } }).reviewHealth(60, 3, NOW);
    expect(idle.projection.current.turnaroundDays).toBeNull();
  });

  test("leaves the backlog open when the pace cannot outrun the inflow", async () => {
    const health = await createService({
      queue: { reviewable: 1108, neverReviewed: 700 },
      pace: { reviewsLast7Days: 244, reviewsLast30Days: 350, activeDaysLast30Days: 10, termsLast7Days: 341 },
    }).reviewHealth(60, 3, NOW);
    expect(health.pace.inflowPerDay.last7Days).toBe(48.7);
    expect(health.projection.current.backlogDaysToClear).toBeNull();
    const goal = health.projection.scenarios.find((scenario) => scenario.reviewsPerDay === 60);
    expect(goal?.backlogDaysToClear).toBe(62);
    const sprint = health.projection.scenarios.find((scenario) => scenario.reviewsPerDay === 120);
    expect(sprint?.backlogDaysToClear).toBe(9.8);
  });

  test("suggests a goal from the inflow and clamps it to a workable range", async () => {
    const busy = await createService({ pace: { termsLast7Days: 341 } }).reviewHealth(60, 3, NOW);
    expect(busy.projection.suggestedDailyReviews).toBe(63);

    const quiet = await createService({ pace: { termsLast7Days: 7 } }).reviewHealth(60, 3, NOW);
    expect(quiet.projection.suggestedDailyReviews).toBe(30);

    const flood = await createService({ pace: { termsLast7Days: 1400 } }).reviewHealth(60, 3, NOW);
    expect(flood.projection.suggestedDailyReviews).toBe(120);
  });

  test("prices scenarios at a planning pace rather than the observed firehose", async () => {
    const health = await createService({
      queue: { reviewable: 1108 },
      leakage: { medianSecondsPerReview: 7.8 },
    }).reviewHealth(60, 3, NOW);
    const byRate = new Map(health.projection.scenarios.map((scenario) => [scenario.reviewsPerDay, scenario]));
    expect(byRate.get(60)?.minutesPerDay).toBe(40);
    expect(byRate.get(120)?.minutesPerDay).toBe(80);
    expect(health.leakage.medianSecondsPerReview).toBe(8);
  });

  test("keeps the goal in the scenario list, sorted, and marks it", async () => {
    const health = await createService({ queue: { reviewable: 300 } }).reviewHealth(45, 3, NOW);
    expect(health.projection.scenarios.map((scenario) => scenario.reviewsPerDay)).toEqual([45, 60, 90, 120]);
    expect(health.projection.scenarios.filter((scenario) => scenario.isGoal).map((scenario) => scenario.reviewsPerDay)).toEqual([45]);
  });
});

describe("review health pace, spacing, and leakage", () => {
  test("reports today's goal progress and caps the bar at 100 percent", async () => {
    const under = await createService({ pace: { reviewsToday: 20 } }).reviewHealth(60, 3, NOW);
    expect(under.pace.goalMet).toBe(false);
    expect(under.pace.progressPercent).toBe(33);

    const over = await createService({ pace: { reviewsToday: 90 } }).reviewHealth(60, 3, NOW);
    expect(over.pace.goalMet).toBe(true);
    expect(over.pace.progressPercent).toBe(100);
  });

  test("survives a goal of zero without dividing by it", async () => {
    const health = await createService({ pace: { reviewsToday: 5 } }).reviewHealth(0, 3, NOW);
    expect(health.pace.progressPercent).toBe(0);
    expect(health.pace.goalMet).toBe(false);
  });

  test("computes the share of terms that were only ever reviewed once", async () => {
    const health = await createService({
      spacing: { medianRepeatIntervalDays: 3.394, medianFirstReviewLatencyHours: 48.46, termsReviewedOnce: 204, termsReviewedTwiceOrMore: 208 },
    }).reviewHealth(60, 3, NOW);
    expect(health.spacing.neverRepeatedPercent).toBe(49.5);
    expect(health.spacing.medianRepeatIntervalDays).toBe(3.4);
    expect(health.spacing.medianFirstReviewLatencyHours).toBe(48.5);
  });

  test("keeps spacing unknown when there are no repeats yet", async () => {
    const health = await createService({ spacing: { termsReviewedOnce: 5 } }).reviewHealth(60, 3, NOW);
    expect(health.spacing.neverRepeatedPercent).toBe(100);
    expect(health.spacing.medianRepeatIntervalDays).toBeNull();

    const empty = await createService().reviewHealth(60, 3, NOW);
    expect(empty.spacing.neverRepeatedPercent).toBeNull();
  });

  test("passes the queue snapshot through unchanged", async () => {
    const health = await createService({
      queue: {
        reviewable: 1108,
        neverReviewed: 700,
        inCooldown: 97,
        eligible: 1011,
        eligibleByRecognition: { unknown: 1005, familiar: 6, uncertain: 0, known: 0 },
      },
    }).reviewHealth(60, 3, NOW);
    expect(health.queue.eligible).toBe(1011);
    expect(health.queue.eligibleByRecognition.unknown).toBe(1005);
  });
});

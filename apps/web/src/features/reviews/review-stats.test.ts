import { describe, expect, test } from "vitest";
import type { Recognition, TermReview } from "@/types/api";
import { buildReviewStats, buildWeeklyReviewBuckets } from "./review-stats";

const DAY_MS = 86_400_000;
/** A fixed Sunday afternoon in local time keeps week boundaries deterministic. */
const NOW = new Date(2026, 10, 8, 12, 0, 0);

function review(id: string, createdAt: Date, recognition: Recognition = "known"): TermReview {
  return {
    id,
    termId: "term-1",
    encounterId: null,
    recognition,
    note: null,
    createdAt: createdAt.toISOString(),
    term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "verb" },
    encounter: null,
  };
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

describe("buildReviewStats", () => {
  test("returns an empty summary for a term with no check-ins", () => {
    expect(buildReviewStats([], NOW)).toEqual({
      total: 0,
      firstReviewedAt: null,
      lastReviewedAt: null,
      reviewsLast7Days: 0,
      reviewsLast30Days: 0,
      latestRecognition: null,
      previousRecognition: null,
      byRecognition: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
      medianIntervalDays: null,
      activeDays: 0,
    });
  });

  test("counts recognition, recent activity, and the latest rating", () => {
    const reviews = [
      review("1", daysAgo(40), "unknown"),
      review("2", daysAgo(10), "familiar"),
      review("3", daysAgo(5), "uncertain"),
      review("4", daysAgo(1), "known"),
    ];

    const stats = buildReviewStats(reviews, NOW);

    expect(stats.total).toBe(4);
    expect(stats.byRecognition).toEqual({ unknown: 1, familiar: 1, uncertain: 1, known: 1 });
    expect(stats.reviewsLast7Days).toBe(2);
    expect(stats.reviewsLast30Days).toBe(3);
    expect(stats.latestRecognition).toBe("known");
    expect(stats.previousRecognition).toBe("uncertain");
    expect(stats.firstReviewedAt).toBe(reviews[0]!.createdAt);
    expect(stats.lastReviewedAt).toBe(reviews[3]!.createdAt);
    expect(stats.activeDays).toBe(4);
  });

  test("uses the median gap between consecutive check-ins", () => {
    const stats = buildReviewStats([
      review("1", daysAgo(10)),
      review("2", daysAgo(8)),
      review("3", daysAgo(0)),
    ], NOW);

    expect(stats.medianIntervalDays).toBe(5);
  });

  test("averages the two middle gaps for an even number of intervals", () => {
    const stats = buildReviewStats([
      review("1", daysAgo(10)),
      review("2", daysAgo(8)),
      review("3", daysAgo(5)),
      review("4", daysAgo(3)),
      review("5", daysAgo(0)),
    ], NOW);

    expect(stats.medianIntervalDays).toBe(2.5);
  });

  test("counts one active day even when a term is reviewed twice that day", () => {
    const stats = buildReviewStats([
      review("1", new Date(2026, 10, 4, 9)),
      review("2", new Date(2026, 10, 4, 18)),
      review("3", new Date(2026, 10, 6, 12)),
    ], NOW);

    expect(stats.total).toBe(3);
    expect(stats.activeDays).toBe(2);
  });
});

describe("buildWeeklyReviewBuckets", () => {
  test("returns twelve Monday-to-Sunday buckets ending with the current week", () => {
    const buckets = buildWeeklyReviewBuckets([
      review("current", new Date(2026, 10, 4, 12)),
      review("previous", new Date(2026, 9, 28, 12)),
      review("oldest", new Date(2026, 7, 19, 12)),
      review("outside", new Date(2026, 7, 12, 12)),
    ], NOW);

    expect(buckets).toHaveLength(12);
    expect(buckets.at(-1)).toMatchObject({ start: "2026-11-02", end: "2026-11-08", reviews: 1 });
    expect(buckets.at(-2)).toMatchObject({ start: "2026-10-26", end: "2026-11-01", reviews: 1 });
    expect(buckets[0]).toMatchObject({ start: "2026-08-17", end: "2026-08-23", reviews: 1 });
    expect(buckets.reduce((sum, bucket) => sum + bucket.reviews, 0)).toBe(3);
  });

  test("keeps empty weeks in the strip", () => {
    const buckets = buildWeeklyReviewBuckets([], NOW);

    expect(buckets).toHaveLength(12);
    expect(buckets.every((bucket) => bucket.reviews === 0)).toBe(true);
  });
});

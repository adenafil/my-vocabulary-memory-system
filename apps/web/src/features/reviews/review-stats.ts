import type { Recognition, TermReview } from "@/types/api";

const DAY_MS = 86_400_000;

export const RECOGNITION_ORDER: Recognition[] = ["unknown", "familiar", "uncertain", "known"];

export type ReviewRecognitionCounts = Record<Recognition, number>;

export type ReviewStats = {
  total: number;
  firstReviewedAt: string | null;
  lastReviewedAt: string | null;
  reviewsLast7Days: number;
  reviewsLast30Days: number;
  latestRecognition: Recognition | null;
  previousRecognition: Recognition | null;
  byRecognition: ReviewRecognitionCounts;
  medianIntervalDays: number | null;
  activeDays: number;
};

export type WeeklyReviewBucket = {
  /** Local calendar date (YYYY-MM-DD) of the Monday that opens the week. */
  start: string;
  /** Local calendar date (YYYY-MM-DD) of the Sunday that closes the week. */
  end: string;
  /** Short label for the week, for example "Sep 1". */
  label: string;
  /** Short month label, for example "Sep". */
  month: string;
  reviews: number;
};

function emptyRecognitionCounts(): ReviewRecognitionCounts {
  return { unknown: 0, familiar: 0, uncertain: 0, known: 0 };
}

function timeOf(value: string): number {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function sortedReviews(reviews: TermReview[]): TermReview[] {
  return [...reviews].sort((left, right) => timeOf(left.createdAt) - timeOf(right.createdAt) || left.id.localeCompare(right.id));
}

function localDateKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function startOfLocalWeek(now: Date): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const daysSinceMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - daysSinceMonday);
  return start;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Aggregate one term's deliberate check-ins without loading any extra API data. */
export function buildReviewStats(reviews: TermReview[], now: Date = new Date()): ReviewStats {
  const chronological = sortedReviews(reviews);
  const nowTime = now.getTime();
  const byRecognition = emptyRecognitionCounts();
  const activeDates = new Set<string>();
  let reviewsLast7Days = 0;
  let reviewsLast30Days = 0;

  for (const review of chronological) {
    const time = timeOf(review.createdAt);
    byRecognition[review.recognition] += 1;
    activeDates.add(localDateKey(time));
    if (time <= nowTime && time >= nowTime - 7 * DAY_MS) reviewsLast7Days += 1;
    if (time <= nowTime && time >= nowTime - 30 * DAY_MS) reviewsLast30Days += 1;
  }

  const intervals = chronological.slice(1).map((review, index) =>
    (timeOf(review.createdAt) - timeOf(chronological[index]!.createdAt)) / DAY_MS,
  );
  const medianInterval = median(intervals);

  return {
    total: chronological.length,
    firstReviewedAt: chronological[0]?.createdAt ?? null,
    lastReviewedAt: chronological.at(-1)?.createdAt ?? null,
    reviewsLast7Days,
    reviewsLast30Days,
    latestRecognition: chronological.at(-1)?.recognition ?? null,
    previousRecognition: chronological.at(-2)?.recognition ?? null,
    byRecognition,
    medianIntervalDays: medianInterval === null ? null : Math.round(medianInterval * 10) / 10,
    activeDays: activeDates.size,
  };
}

/** Twelve Monday-to-Sunday buckets ending with the current local week. */
export function buildWeeklyReviewBuckets(reviews: TermReview[], now: Date = new Date(), weeks = 12): WeeklyReviewBucket[] {
  const currentWeekStart = startOfLocalWeek(now);
  const firstWeekStart = new Date(currentWeekStart);
  firstWeekStart.setDate(firstWeekStart.getDate() - (weeks - 1) * 7);
  const label = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "short" });
  const times = reviews.map((review) => timeOf(review.createdAt));

  return Array.from({ length: weeks }, (_, index) => {
    const start = new Date(firstWeekStart);
    start.setDate(start.getDate() + index * 7);
    const nextStart = new Date(start);
    nextStart.setDate(nextStart.getDate() + 7);
    const startTime = start.getTime();
    const endTime = nextStart.getTime();
    return {
      start: localDateKey(startTime),
      end: localDateKey(endTime - 1),
      label: label.format(start),
      month: monthLabel.format(start),
      reviews: times.filter((time) => time >= startTime && time < endTime).length,
    };
  });
}

import { AppError } from "../../http/errors";
import type { recognitionValues } from "../../db/schema";
import { DAY_MS, startOfAppDate, startOfAppDay, toAppDateString } from "../../lib/app-day";
import { REVIEW_COOLDOWN_HOURS } from "../reviews/review.service";
import type { StatsRepository, TermAggregate, TermEncounterExcerpt } from "./stats.repository";
import { decodeTermCursor, encodeTermCursor } from "./term-cursor";

type Recognition = (typeof recognitionValues)[number];

export type TermSort = "frequent" | "recent" | "alpha" | "random";

export type TermEncounterPreview = Pick<TermEncounterExcerpt, "meaningInContext" | "note">;

export type TermStat = TermAggregate & { recognitionSequence: Recognition[]; latestEncounter: TermEncounterPreview | null };

export type ActivityDay = {
  date: string;
  captures: number;
  curated: number;
  terms: number;
  encounters: number;
  reviews: number;
};

export type ActivitySummary = {
  days: number;
  startDate: string;
  endDate: string;
  totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number };
  buckets: ActivityDay[];
};

export function isLearnedJourney(sequence: readonly Recognition[]): boolean {
  return sequence.length > 0 && sequence[0] === "unknown" && sequence.at(-1) === "known";
}

export function isForgottenJourney(sequence: readonly Recognition[]): boolean {
  return sequence.length > 0 && sequence.includes("known") && sequence.at(-1) !== "known";
}

/** Days a saved review keeps its term out of the queue, derived from the review cooldown. */
const COOLDOWN_DAYS = REVIEW_COOLDOWN_HOURS / 24;
/** A review less than this long after a sitting's previous review counts as the same sitting. */
export const SITTING_GAP_MINUTES = 45;
/** A goal this much above the daily inflow drains the backlog while keeping the queue healthy. */
const GOAL_INFLOW_MULTIPLIER = 1.3;
/** Planning cost per card. Deliberately slower than the observed firehose pace. */
export const PLANNING_SECONDS_PER_REVIEW = 40;
const SCENARIO_RATES = [60, 90, 120] as const;

export type ReviewHealth = {
  queue: {
    reviewable: number;
    neverReviewed: number;
    inCooldown: number;
    eligible: number;
    eligibleByRecognition: Record<Recognition, number>;
  };
  pace: {
    reviewsTotal: number;
    reviewsToday: number;
    reviewsLast7Days: number;
    reviewsLast30Days: number;
    activeDaysLast30Days: number;
    averagePerActiveDay: number;
    inflowPerDay: { last7Days: number; last30Days: number };
    goal: number;
    goalMet: boolean;
    progressPercent: number;
  };
  spacing: {
    medianRepeatIntervalDays: number | null;
    medianFirstReviewLatencyHours: number | null;
    termsReviewedOnce: number;
    termsReviewedTwiceOrMore: number;
    neverRepeatedPercent: number | null;
  };
  leakage: {
    sameDayRepeats: number;
    sameSittingRepeats: number;
    medianSecondsPerReview: number | null;
  };
  projection: {
    current: {
      rate: number;
      turnaroundDays: number | null;
      backlogDaysToClear: number | null;
    };
    scenarios: Array<{
      reviewsPerDay: number;
      turnaroundDays: number;
      backlogDaysToClear: number | null;
      minutesPerDay: number;
      isGoal: boolean;
    }>;
    suggestedDailyReviews: number;
  };
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export class StatsService {
  constructor(private readonly repository: StatsRepository) {}

  private async sequences(): Promise<Map<string, Recognition[]>> {
    const rated = await this.repository.ratedEncounters();
    const sequences = new Map<string, Recognition[]>();
    for (const row of rated) {
      const sequence = sequences.get(row.termId) ?? [];
      sequence.push(row.recognition);
      sequences.set(row.termId, sequence);
    }
    return sequences;
  }

  async overview() {
    const [aggregates, sequences] = await Promise.all([
      this.repository.termAggregates(),
      this.sequences(),
    ]);
    const learned = aggregates.filter((row) => isLearnedJourney(sequences.get(row.termId) ?? []));
    const forgotten = aggregates.filter((row) => isForgottenJourney(sequences.get(row.termId) ?? []));
    return {
      learned: learned.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
      forgotten: forgotten.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
    };
  }

  async terms(input: { sort: TermSort; limit: number; seed?: string; cursor?: string }): Promise<{ terms: TermStat[]; total: number; nextCursor: string | null }> {
    const sort = input.sort;
    const trimmedSeed = input.seed?.trim() ? input.seed.trim() : undefined;
    if (sort === "random" && !trimmedSeed) {
      throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    }
    const decoded = input.cursor ? decodeTermCursor(input.cursor) : undefined;
    if (decoded) {
      if (decoded.sort !== sort) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: "cursor", message: "Cursor does not match the requested sort order." },
        ]);
      }
      if (sort === "random" && (decoded.seed ?? undefined) !== trimmedSeed) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: "cursor", message: "Cursor does not match the requested seed." },
        ]);
      }
    }

    const stale = () => {
      throw new AppError("TERM_LIST_CHANGED", "The terms list changed while paging. Start over from the first page.", 409);
    };

    const cursorKeys = decoded
      ? {
          termId: decoded.termId,
          ...(decoded.encounterCount !== undefined ? { encounterCount: decoded.encounterCount } : {}),
          ...(decoded.lastSeen !== undefined ? { lastSeen: decoded.lastSeen } : {}),
          ...(decoded.canonicalForm !== undefined ? { canonicalForm: decoded.canonicalForm } : {}),
          ...(decoded.partOfSpeech !== undefined ? { partOfSpeech: decoded.partOfSpeech } : {}),
          ...(decoded.randomKey !== undefined ? { randomKey: decoded.randomKey } : {}),
        }
      : undefined;

    const buildNextCursor = (last: { termId: string; encounterCount: number; lastSeen: Date | null; canonicalForm: string; partOfSpeech: string; randomKey?: string | null }, revision: number): string | null => {
      if (sort === "frequent") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, encounterCount: last.encounterCount, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (sort === "recent") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, lastSeen: last.lastSeen, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (sort === "alpha") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (typeof last.randomKey === "string") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, randomKey: last.randomKey });
      }
      return null;
    };

    const readPage = async (revision: number) => {
      const rows = await this.repository.listTermPage({
        sort,
        ...(trimmedSeed ? { seed: trimmedSeed } : {}),
        limit: input.limit + 1,
        ...(cursorKeys ? { cursor: cursorKeys } : {}),
      });
      const hasNextPage = rows.length > input.limit;
      const page = rows.slice(0, input.limit);
      const termIds = page.map((row) => row.termId);
      const [sequences, excerpts] = await Promise.all([
        this.sequencesForTerms(termIds),
        this.latestExcerptsForTerms(termIds),
      ]);
      const terms = page.map((row) => {
        const { randomKey: _randomKey, ...aggregate } = row;
        const excerpt = excerpts.get(row.termId);
        return {
          ...aggregate,
          recognitionSequence: sequences.get(row.termId) ?? [],
          latestEncounter: excerpt ? { meaningInContext: excerpt.meaningInContext, note: excerpt.note } : null,
        };
      });
      const last = page.at(-1);
      const nextCursor = hasNextPage && last ? buildNextCursor(last, revision) : null;
      return { terms, nextCursor };
    };

    if (!decoded) {
      // Return a first page only when its count, rows, and recognition sequences
      // were read while the collection revision remained unchanged.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const revisionBefore = await this.repository.getTermListRevision();
        const total = await this.repository.countTerms();
        const result = total === 0
          ? { terms: [], nextCursor: null }
          : await readPage(revisionBefore);
        const revisionAfter = await this.repository.getTermListRevision();
        if (revisionBefore === revisionAfter) return { ...result, total };
      }
      throw new AppError("TERM_LIST_BUSY", "The terms list is changing. Please retry the request.", 503);
    }

    const revisionBefore = await this.repository.getTermListRevision();
    if (decoded.revision !== revisionBefore) stale();
    const total = await this.repository.countTerms();
    const { terms, nextCursor } = await readPage(revisionBefore);
    const revisionAfter = await this.repository.getTermListRevision();
    if (revisionAfter !== revisionBefore) stale();
    return { terms, total, nextCursor };
  }

  private async sequencesForTerms(termIds: string[]): Promise<Map<string, Recognition[]>> {
    if (termIds.length === 0) return new Map();
    const forTerms = this.repository.ratedEncountersForTerms?.bind(this.repository);
    const rated = forTerms
      ? await forTerms(termIds)
      : (await this.repository.ratedEncounters()).filter((row) => termIds.includes(row.termId));
    const sequences = new Map<string, Recognition[]>();
    for (const row of rated) {
      const sequence = sequences.get(row.termId) ?? [];
      sequence.push(row.recognition);
      sequences.set(row.termId, sequence);
    }
    return sequences;
  }

  private async latestExcerptsForTerms(termIds: string[]): Promise<Map<string, TermEncounterExcerpt>> {
    if (termIds.length === 0) return new Map();
    const rows = await this.repository.latestEncountersForTerms(termIds);
    // Blank values (empty or whitespace-only) mean "nothing recorded": report
    // them as null so clients see one shape, and trim what previews. A row with
    // no surviving field carries no preview at all.
    const previews = new Map<string, TermEncounterExcerpt>();
    for (const row of rows) {
      const meaningInContext = row.meaningInContext?.trim() || null;
      const note = row.note?.trim() || null;
      if (meaningInContext === null && note === null) continue;
      previews.set(row.termId, { termId: row.termId, meaningInContext, note });
    }
    return previews;
  }

  async activity(input: { days?: 7 | 30 | 365; start?: string; end?: string }, now = new Date()): Promise<ActivitySummary> {
    const todayKey = toAppDateString(startOfAppDay(now));
    let startKey: string;
    let endKey: string;

    if (input.start !== undefined && input.end !== undefined) {
      startKey = input.start;
      // A calendar year that has not finished yet ends today, not in the future.
      endKey = input.end > todayKey ? todayKey : input.end;
      if (startKey > endKey) {
        throw new AppError("VALIDATION_ERROR", "The start date must be before the end date.", 400, [
          { path: "start", message: "The start date must be before the end date." },
        ]);
      }
    } else {
      const days = input.days ?? 30;
      endKey = todayKey;
      startKey = toAppDateString(new Date(startOfAppDate(todayKey).getTime() - (days - 1) * DAY_MS));
    }

    const start = startOfAppDate(startKey);
    const endExclusive = new Date(startOfAppDate(endKey).getTime() + DAY_MS);
    const days = Math.round((endExclusive.getTime() - start.getTime()) / DAY_MS);
    if (days > 3_660) {
      throw new AppError("VALIDATION_ERROR", "Choose a range of up to 10 years.", 400, [
        { path: "end", message: "Choose a range of up to 10 years." },
      ]);
    }

    const counts = await this.repository.activityCounts(start, endExclusive);
    const captures = new Map(counts.captures.map((row) => [row.day, row.count]));
    const curated = new Map(counts.curated.map((row) => [row.day, row.count]));
    const termCounts = new Map(counts.terms.map((row) => [row.day, row.count]));
    const encounterCounts = new Map(counts.encounters.map((row) => [row.day, row.count]));
    const reviewCounts = new Map(counts.reviews.map((row) => [row.day, row.count]));
    const buckets: ActivityDay[] = [];
    for (let index = 0; index < days; index += 1) {
      const key = toAppDateString(new Date(start.getTime() + index * DAY_MS));
      buckets.push({
        date: key,
        captures: captures.get(key) ?? 0,
        curated: curated.get(key) ?? 0,
        terms: termCounts.get(key) ?? 0,
        encounters: encounterCounts.get(key) ?? 0,
        reviews: reviewCounts.get(key) ?? 0,
      });
    }
    const totals = buckets.reduce(
      (sum, bucket) => ({
        captures: sum.captures + bucket.captures,
        curated: sum.curated + bucket.curated,
        terms: sum.terms + bucket.terms,
        encounters: sum.encounters + bucket.encounters,
        reviews: sum.reviews + bucket.reviews,
      }),
      { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
    );
    return { days, startDate: startKey, endDate: endKey, totals, buckets };
  }

  /** Calendar years that can be offered by the activity range picker. */
  async activityYears(now = new Date()): Promise<{ years: number[] }> {
    const currentYear = Number(toAppDateString(startOfAppDay(now)).slice(0, 4));
    const recordedYears = await this.repository.activityYears();
    if (recordedYears.length === 0) return { years: [] };
    const earliestYear = Math.min(...recordedYears);
    if (earliestYear > currentYear) return { years: [] };
    return {
      years: Array.from({ length: currentYear - earliestYear + 1 }, (_, index) => currentYear - index),
    };
  }

  /**
   * Descriptive review health: what is waiting, how fast it is moving, how far
   * apart repeats land, and how much effort repeats the same term.
   *
   * `turnaroundDays` follows from the cooldown: at a steady rate of R reviews a
   * day, roughly 3R terms are resting, so the queue cycles in
   * `reviewable / R - 3` days. It is a model, not a measurement.
   */
  async reviewHealth(goal: number, now = new Date()): Promise<ReviewHealth> {
    const todayStart = startOfAppDay(now);
    const start7 = new Date(todayStart.getTime() - 6 * DAY_MS);
    const start30 = new Date(todayStart.getTime() - 29 * DAY_MS);
    const cutoff = new Date(now.getTime() - REVIEW_COOLDOWN_HOURS * 60 * 60 * 1_000);

    const [queue, pace, spacing, leakage] = await Promise.all([
      this.repository.reviewQueueSnapshot(cutoff),
      this.repository.reviewPace({ todayStart, start7, start30 }),
      this.repository.reviewSpacing(),
      this.repository.reviewLeakage(SITTING_GAP_MINUTES),
    ]);

    const averagePerActiveDay = pace.activeDaysLast30Days > 0
      ? pace.reviewsLast30Days / pace.activeDaysLast30Days
      : 0;
    // Projections compare against calendar-day inflow, so the current rate must
    // be a calendar-day rate too. The active-day average stays descriptive only.
    const currentRate = round1(pace.reviewsLast7Days / 7);
    const inflowPerDay = {
      last7Days: pace.termsLast7Days / 7,
      last30Days: pace.termsLast30Days / 30,
    };

    const turnaroundDays = (rate: number): number | null => rate > 0
      ? Math.max(0, round1(queue.reviewable / rate - COOLDOWN_DAYS))
      : null;
    const backlogDaysToClear = (rate: number): number | null => rate > inflowPerDay.last7Days
      ? round1(queue.neverReviewed / (rate - inflowPerDay.last7Days))
      : null;

    const rates = [...new Set<number>([...SCENARIO_RATES, Math.round(goal)])].sort((left, right) => left - right);
    const scenarios = rates.map((reviewsPerDay) => ({
      reviewsPerDay,
      turnaroundDays: turnaroundDays(reviewsPerDay) ?? 0,
      backlogDaysToClear: backlogDaysToClear(reviewsPerDay),
      minutesPerDay: Math.round((reviewsPerDay * PLANNING_SECONDS_PER_REVIEW) / 60),
      isGoal: reviewsPerDay === Math.round(goal),
    }));

    const reviewedTerms = spacing.termsReviewedOnce + spacing.termsReviewedTwiceOrMore;
    return {
      queue,
      pace: {
        ...pace,
        averagePerActiveDay: round1(averagePerActiveDay),
        inflowPerDay: {
          last7Days: round1(inflowPerDay.last7Days),
          last30Days: round1(inflowPerDay.last30Days),
        },
        goal,
        goalMet: goal > 0 && pace.reviewsToday >= goal,
        progressPercent: goal > 0 ? Math.min(100, Math.round((pace.reviewsToday / goal) * 100)) : 0,
      },
      spacing: {
        ...spacing,
        medianRepeatIntervalDays: spacing.medianRepeatIntervalDays === null ? null : round1(spacing.medianRepeatIntervalDays),
        medianFirstReviewLatencyHours: spacing.medianFirstReviewLatencyHours === null ? null : round1(spacing.medianFirstReviewLatencyHours),
        neverRepeatedPercent: reviewedTerms > 0 ? round1((spacing.termsReviewedOnce / reviewedTerms) * 100) : null,
      },
      leakage: {
        ...leakage,
        medianSecondsPerReview: leakage.medianSecondsPerReview === null ? null : Math.round(leakage.medianSecondsPerReview),
      },
      projection: {
        current: {
          rate: currentRate,
          turnaroundDays: turnaroundDays(currentRate),
          backlogDaysToClear: backlogDaysToClear(currentRate),
        },
        scenarios,
        suggestedDailyReviews: clamp(Math.round(inflowPerDay.last7Days * GOAL_INFLOW_MULTIPLIER), 30, 120),
      },
    };
  }
}

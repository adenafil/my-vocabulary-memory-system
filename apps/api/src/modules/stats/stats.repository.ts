import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql, type AnyColumn, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Database } from "../../db/client";
import { APP_TIME_ZONE } from "../../lib/app-day";
import { captures, encounters, termListState, termReviews, terms } from "../../db/schema";
import { AppError } from "../../http/errors";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export type TermAggregate = {
  termId: string;
  canonicalForm: string;
  normalizedForm: string;
  partOfSpeech: string;
  encounterCount: number;
  firstSeen: Date | null;
  lastSeen: Date | null;
};

export type RatedEncounter = {
  termId: string;
  recognition: Recognition;
  createdAt: Date;
  id: string;
};

export type TermEncounterExcerpt = {
  termId: string;
  meaningInContext: string | null;
  note: string | null;
};

export type ActivityBucketInput = {
  day: string;
  count: number;
};

export type ActivityCounts = {
  captures: ActivityBucketInput[];
  curated: ActivityBucketInput[];
  terms: ActivityBucketInput[];
  encounters: ActivityBucketInput[];
  reviews: ActivityBucketInput[];
};

/** Latest recognition per term, split by whether the term is resting in its cooldown. */
export type ReviewQueueSnapshot = {
  reviewable: number;
  neverReviewed: number;
  inCooldown: number;
  eligible: number;
  eligibleByRecognition: Record<Recognition, number>;
};

/** Raw review and term-inflow counts. The service turns these into per-day rates. */
export type ReviewPaceCounts = {
  reviewsTotal: number;
  reviewsToday: number;
  reviewsLast7Days: number;
  reviewsLast30Days: number;
  activeDaysLast30Days: number;
  termsLast7Days: number;
  termsLast30Days: number;
};

/** How the collection repeats itself: interval between repeats and delay before the first review. */
export type ReviewSpacingStats = {
  medianRepeatIntervalDays: number | null;
  medianFirstReviewLatencyHours: number | null;
  termsReviewedOnce: number;
  termsReviewedTwiceOrMore: number;
};

/** Effort that does not move a term forward: repeated reviews and the pace cards were rated at. */
export type ReviewLeakageStats = {
  sameDayRepeats: number;
  sameSittingRepeats: number;
  medianSecondsPerReview: number | null;
};

/** A day's rating moves, split by direction on the unknown → familiar → uncertain → known ladder. */
export type TransitionBucketInput = {
  day: string;
  up: number;
  flat: number;
  down: number;
  gainedKnown: number;
  lostKnown: number;
};

/** Everything the weekly recap needs, one bucket list per metric. */
export type RecapCounts = {
  reviews: ActivityBucketInput[];
  reviewTerms: ActivityBucketInput[];
  newTerms: ActivityBucketInput[];
  captures: ActivityBucketInput[];
  curated: ActivityBucketInput[];
  encounters: ActivityBucketInput[];
  known: ActivityBucketInput[];
  transitions: TransitionBucketInput[];
  sessions: ActivityBucketInput[];
};

/** A consecutive run of WIB days that each hold at least one review. */
export type StreakRun = {
  start: string;
  end: string;
  length: number;
};

/** When terms leave their 72-hour cooldown, plus the terms already waiting. */
export type DueForecastCounts = {
  neverReviewed: number;
  overdue: number;
  dueToday: number;
  days: ActivityBucketInput[];
};

/** One cell of the all-time recognition transition matrix. */
export type RecognitionTransitionRow = {
  previous: Recognition;
  next: Recognition;
  moves: number;
};

/** Rating moves grouped by the WIB Monday that starts their week. */
export type WeeklyTransitionRow = {
  weekStart: string;
  up: number;
  flat: number;
  down: number;
  gainedKnown: number;
  lostKnown: number;
};

export type ReviewHourRow = {
  hour: number;
  reviews: number;
};

/** A term that keeps coming back without reaching `known`. */
export type TroubleTermRow = {
  termId: string;
  canonicalForm: string;
  partOfSpeech: string;
  reviews: number;
  latestRecognition: Recognition;
  lastReviewedAt: Date;
};

export interface StatsRepository {
  countTerms(): Promise<number>;
  termAggregates(): Promise<TermAggregate[]>;
  getTermListRevision(): Promise<number>;
  listTermPage(input: { sort: TermPageSort; seed?: string; limit: number; cursor?: TermPageCursor }): Promise<TermPageRow[]>;
  ratedEncounters(): Promise<RatedEncounter[]>;
  ratedEncountersForTerms(termIds: string[]): Promise<RatedEncounter[]>;
  latestEncountersForTerms(termIds: string[]): Promise<TermEncounterExcerpt[]>;
  activityCounts(start: Date, endExclusive: Date): Promise<ActivityCounts>;
  activityYears(): Promise<number[]>;
  reviewQueueSnapshot(cutoff: Date): Promise<ReviewQueueSnapshot>;
  reviewPace(input: { todayStart: Date; start7: Date; start30: Date }): Promise<ReviewPaceCounts>;
  reviewSpacing(): Promise<ReviewSpacingStats>;
  reviewLeakage(sittingGapMinutes: number): Promise<ReviewLeakageStats>;
  recapCounts(start: Date, endExclusive: Date, sittingGapMinutes: number): Promise<RecapCounts>;
  streakRuns(): Promise<StreakRun[]>;
  dueForecast(input: { now: Date; cooldownHours: number; horizon: Date }): Promise<DueForecastCounts>;
  recognitionTransitions(): Promise<RecognitionTransitionRow[]>;
  weeklyTransitions(start: Date, endExclusive: Date): Promise<WeeklyTransitionRow[]>;
  reviewHours(start: Date): Promise<ReviewHourRow[]>;
  troubleTerms(input: { minReviews: number; limit: number }): Promise<TroubleTermRow[]>;
}

export type TermPageSort = "frequent" | "recent" | "alpha" | "random";

export type TermPageCursor = {
  termId: string;
  encounterCount?: number;
  lastSeen?: Date | null;
  canonicalForm?: string;
  partOfSpeech?: string;
  randomKey?: string;
};

export type TermPageRow = TermAggregate & { randomKey?: string | null };

export class DrizzleStatsRepository implements StatsRepository {
  constructor(private readonly db: Database) {}

  async countTerms(): Promise<number> {
    const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(terms);
    return row?.count ?? 0;
  }

  async getTermListRevision(): Promise<number> {
    const [row] = await this.db.select({ revision: termListState.revision }).from(termListState).where(eq(termListState.id, 1)).limit(1);
    return row?.revision ?? 0;
  }

  async termAggregates(): Promise<TermAggregate[]> {
    return this.db
      .select({
        termId: terms.id,
        canonicalForm: terms.canonicalForm,
        normalizedForm: terms.normalizedForm,
        partOfSpeech: terms.partOfSpeech,
        encounterCount: sql<number>`count(${encounters.id})::int`,
        firstSeen: sql<Date | null>`min(${encounters.createdAt})`,
        lastSeen: sql<Date | null>`max(${encounters.createdAt})`,
      })
      .from(terms)
      .leftJoin(encounters, eq(encounters.termId, terms.id))
      .groupBy(terms.id, terms.canonicalForm, terms.normalizedForm, terms.partOfSpeech);
  }

  async listTermPage(input: { sort: TermPageSort; seed?: string; limit: number; cursor?: TermPageCursor }): Promise<TermPageRow[]> {
    const sort = input.sort;
    const seed = input.seed?.trim() ? input.seed.trim() : undefined;
    if (sort === "random" && !seed) {
      throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    }
    const withRandom = sort === "random";
    // Computed selects need explicit `.as()` aliases: the outer query reads
    // them through the `term_page` subquery.
    // Timestamps are truncated to milliseconds so the cursor carries the exact
    // value used for ordering; JS Dates cannot hold Postgres microsecond precision.
    const aggregates = this.db
      .select({
        termId: terms.id,
        canonicalForm: terms.canonicalForm,
        normalizedForm: terms.normalizedForm,
        partOfSpeech: terms.partOfSpeech,
        encounterCount: sql<number>`count(${encounters.id})::int`.as("encounterCount"),
        firstSeen: sql<Date | null>`date_trunc('milliseconds', min(${encounters.createdAt}))`.as("firstSeen"),
        lastSeen: sql<Date | null>`date_trunc('milliseconds', max(${encounters.createdAt}))`.as("lastSeen"),
        randomKey: withRandom && seed ? sql<string>`md5(concat(${seed}::text, ${terms.id}))`.as("randomKey") : sql<string | null>`null`.as("randomKey"),
      })
      .from(terms)
      .leftJoin(encounters, eq(encounters.termId, terms.id))
      .groupBy(terms.id, terms.canonicalForm, terms.normalizedForm, terms.partOfSpeech)
      .as("term_page");

    const cursor = input.cursor;
    const cursorCondition = (() => {
      if (!cursor) return undefined;
      if (sort === "frequent") {
        const encounterCount = cursor.encounterCount;
        const canonicalForm = cursor.canonicalForm;
        const partOfSpeech = cursor.partOfSpeech;
        if (encounterCount === undefined || canonicalForm === undefined || partOfSpeech === undefined) return undefined;
        return or(
          lt(aggregates.encounterCount, encounterCount),
          and(eq(aggregates.encounterCount, encounterCount), gt(aggregates.canonicalForm, canonicalForm)),
          and(eq(aggregates.encounterCount, encounterCount), eq(aggregates.canonicalForm, canonicalForm), gt(aggregates.partOfSpeech, partOfSpeech)),
          and(eq(aggregates.encounterCount, encounterCount), eq(aggregates.canonicalForm, canonicalForm), eq(aggregates.partOfSpeech, partOfSpeech), gt(aggregates.termId, cursor.termId)),
        );
      }
      if (sort === "recent") {
        const lastSeen = cursor.lastSeen !== undefined ? cursor.lastSeen : undefined;
        const canonicalForm = cursor.canonicalForm;
        const partOfSpeech = cursor.partOfSpeech;
        if (lastSeen === undefined || canonicalForm === undefined || partOfSpeech === undefined) return undefined;
        if (lastSeen === null) {
          return and(
            isNull(aggregates.lastSeen),
            or(
              gt(aggregates.canonicalForm, canonicalForm),
              and(eq(aggregates.canonicalForm, canonicalForm), gt(aggregates.partOfSpeech, partOfSpeech)),
              and(eq(aggregates.canonicalForm, canonicalForm), eq(aggregates.partOfSpeech, partOfSpeech), gt(aggregates.termId, cursor.termId)),
            ),
          );
        }
        return or(
          lt(aggregates.lastSeen, lastSeen),
          and(eq(aggregates.lastSeen, lastSeen), gt(aggregates.canonicalForm, canonicalForm)),
          and(eq(aggregates.lastSeen, lastSeen), eq(aggregates.canonicalForm, canonicalForm), gt(aggregates.partOfSpeech, partOfSpeech)),
          and(eq(aggregates.lastSeen, lastSeen), eq(aggregates.canonicalForm, canonicalForm), eq(aggregates.partOfSpeech, partOfSpeech), gt(aggregates.termId, cursor.termId)),
          isNull(aggregates.lastSeen),
        );
      }
      if (sort === "alpha") {
        const canonicalForm = cursor.canonicalForm;
        const partOfSpeech = cursor.partOfSpeech;
        if (canonicalForm === undefined || partOfSpeech === undefined) return undefined;
        return or(
          gt(aggregates.canonicalForm, canonicalForm),
          and(eq(aggregates.canonicalForm, canonicalForm), gt(aggregates.partOfSpeech, partOfSpeech)),
          and(eq(aggregates.canonicalForm, canonicalForm), eq(aggregates.partOfSpeech, partOfSpeech), gt(aggregates.termId, cursor.termId)),
        );
      }
      const randomKey = cursor.randomKey;
      if (!randomKey) return undefined;
      return or(
        gt(aggregates.randomKey, randomKey),
        and(eq(aggregates.randomKey, randomKey), gt(aggregates.termId, cursor.termId)),
      );
    })();

    const orderBy = (() => {
      if (sort === "recent") {
        return [sql`${aggregates.lastSeen} DESC NULLS LAST`, asc(aggregates.canonicalForm), asc(aggregates.partOfSpeech), asc(aggregates.termId)];
      }
      if (sort === "alpha") {
        return [asc(aggregates.canonicalForm), asc(aggregates.partOfSpeech), asc(aggregates.termId)];
      }
      if (sort === "random") {
        return [asc(aggregates.randomKey), asc(aggregates.termId)];
      }
      return [sql`${aggregates.encounterCount} DESC`, asc(aggregates.canonicalForm), asc(aggregates.partOfSpeech), asc(aggregates.termId)];
    })();

    return this.db.select().from(aggregates).where(cursorCondition).orderBy(...orderBy).limit(input.limit);
  }

  async ratedEncounters(): Promise<RatedEncounter[]> {
    const rows = await this.db
      .select({
        termId: encounters.termId,
        recognition: encounters.recognition,
        createdAt: encounters.createdAt,
        id: encounters.id,
      })
      .from(encounters)
      .where(sql`${encounters.recognition} is not null`)
      .orderBy(encounters.createdAt, encounters.id);
    return rows.flatMap((row) => row.recognition ? [{ termId: row.termId, recognition: row.recognition, createdAt: row.createdAt, id: row.id }] : []);
  }

  async ratedEncountersForTerms(termIds: string[]): Promise<RatedEncounter[]> {
    if (termIds.length === 0) return [];
    const rows = await this.db
      .select({
        termId: encounters.termId,
        recognition: encounters.recognition,
        createdAt: encounters.createdAt,
        id: encounters.id,
      })
      .from(encounters)
      .where(and(isNotNull(encounters.recognition), inArray(encounters.termId, termIds)))
      .orderBy(encounters.createdAt, encounters.id);
    return rows.flatMap((row) => row.recognition ? [{ termId: row.termId, recognition: row.recognition, createdAt: row.createdAt, id: row.id }] : []);
  }

  /** The most recent encounter per term that recorded a meaning or a note, so list cards can preview real content. */
  async latestEncountersForTerms(termIds: string[]): Promise<TermEncounterExcerpt[]> {
    if (termIds.length === 0) return [];
    // Blank text counts as "nothing recorded": API clients can store "" or
    // whitespace-only values instead of null, and a blank newest row would
    // otherwise shadow older real content. PostgreSQL's POSIX [[:space:]] does
    // not cover every character removed by JS `trim()` (notably NBSP/BOM), so
    // pass the same trim-character set to btrim explicitly.
    const trimWhitespace = "\u0009\u000a\u000b\u000c\u000d \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
    const recorded = (column: AnyColumn) => and(isNotNull(column), sql`btrim(${column}, ${trimWhitespace}) <> ''`);
    return this.db
      .selectDistinctOn([encounters.termId], {
        termId: encounters.termId,
        meaningInContext: encounters.meaningInContext,
        note: encounters.note,
      })
      .from(encounters)
      .where(and(inArray(encounters.termId, termIds), or(recorded(encounters.meaningInContext), recorded(encounters.note))))
      .orderBy(encounters.termId, desc(encounters.createdAt), desc(encounters.id));
  }

  async activityCounts(start: Date, endExclusive: Date): Promise<ActivityCounts> {
    // Inline the zone so the SELECT and GROUP BY expressions are textually
    // identical; two bound parameters would make Postgres treat them as
    // different expressions.
    const appTimeZone = sql.raw(`'${APP_TIME_ZONE}'`);
    const day = (column: SQLWrapper) => sql<string>`to_char(${column} at time zone ${appTimeZone}, 'YYYY-MM-DD')`;
    const [captureRows, curated, termRows, encounterRows, reviewRows] = await Promise.all([
      this.db
        .select({ day: day(captures.uploadedAt).as("day"), count: sql<number>`count(*)::int` })
        .from(captures)
        .where(sql`${captures.uploadedAt} >= ${start} and ${captures.uploadedAt} < ${endExclusive}`)
        .groupBy(day(captures.uploadedAt)),
      this.db
        .select({ day: day(captures.curatedAt).as("day"), count: sql<number>`count(*)::int` })
        .from(captures)
        .where(sql`${captures.curatedAt} is not null and ${captures.curatedAt} >= ${start} and ${captures.curatedAt} < ${endExclusive}`)
        .groupBy(day(captures.curatedAt)),
      this.db
        .select({ day: day(terms.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(terms)
        .where(sql`${terms.createdAt} >= ${start} and ${terms.createdAt} < ${endExclusive}`)
        .groupBy(day(terms.createdAt)),
      this.db
        .select({ day: day(encounters.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(encounters)
        .where(sql`${encounters.createdAt} >= ${start} and ${encounters.createdAt} < ${endExclusive}`)
        .groupBy(day(encounters.createdAt)),
      this.db
        .select({ day: day(termReviews.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(termReviews)
        .where(sql`${termReviews.createdAt} >= ${start} and ${termReviews.createdAt} < ${endExclusive}`)
        .groupBy(day(termReviews.createdAt)),
    ]);
    return { captures: captureRows, curated, terms: termRows, encounters: encounterRows, reviews: reviewRows };
  }

  /** Every WIB calendar year that holds at least one recorded event, newest first. */
  async activityYears(): Promise<number[]> {
    const appTimeZone = sql.raw(`'${APP_TIME_ZONE}'`);
    const rows = await this.rawRows<{ year: number }>(sql`
      select distinct to_char(activity_at at time zone ${appTimeZone}, 'YYYY')::int as year
      from (
        select uploaded_at as activity_at from captures
        union all select curated_at from captures where curated_at is not null
        union all select created_at from terms
        union all select created_at from encounters
        union all select created_at from term_reviews
      ) events
      order by year desc
    `);
    return rows.map((row) => Number(row.year)).filter((year) => Number.isFinite(year));
  }

  /**
   * `execute` resolves to the driver's result shape: bun-sql returns the row
   * array directly, while other PostgreSQL drivers wrap it in `{ rows }`.
   */
  private async rawRows<T>(query: SQL): Promise<T[]> {
    const result: unknown = await this.db.execute(query);
    if (Array.isArray(result)) return result as T[];
    const rows = (result as { rows?: unknown } | null)?.rows;
    return Array.isArray(rows) ? (rows as T[]) : [];
  }

  async reviewQueueSnapshot(cutoff: Date): Promise<ReviewQueueSnapshot> {
    const [row] = await this.rawRows<{
      reviewable: number;
      never_reviewed: number;
      in_cooldown: number;
      eligible: number;
      eligible_unknown: number;
      eligible_familiar: number;
      eligible_uncertain: number;
      eligible_known: number;
    }>(sql`
      with latest as (
        select distinct on (term_id) term_id, recognition
        from encounters
        order by term_id, created_at desc, id desc
      ), last_review as (
        select distinct on (term_id) term_id, created_at
        from term_reviews
        order by term_id, created_at desc, id desc
      ), joined as (
        select l.recognition, lr.created_at as reviewed_at
        from latest l
        left join last_review lr using (term_id)
      )
      select
        count(*)::int as reviewable,
        count(*) filter (where reviewed_at is null)::int as never_reviewed,
        count(*) filter (where reviewed_at is not null and reviewed_at > ${cutoff})::int as in_cooldown,
        count(*) filter (where reviewed_at is null or reviewed_at <= ${cutoff})::int as eligible,
        count(*) filter (where (reviewed_at is null or reviewed_at <= ${cutoff}) and recognition = 'unknown')::int as eligible_unknown,
        count(*) filter (where (reviewed_at is null or reviewed_at <= ${cutoff}) and recognition = 'familiar')::int as eligible_familiar,
        count(*) filter (where (reviewed_at is null or reviewed_at <= ${cutoff}) and recognition = 'uncertain')::int as eligible_uncertain,
        count(*) filter (where (reviewed_at is null or reviewed_at <= ${cutoff}) and recognition = 'known')::int as eligible_known
      from joined
    `);
    return {
      reviewable: row?.reviewable ?? 0,
      neverReviewed: row?.never_reviewed ?? 0,
      inCooldown: row?.in_cooldown ?? 0,
      eligible: row?.eligible ?? 0,
      eligibleByRecognition: {
        unknown: row?.eligible_unknown ?? 0,
        familiar: row?.eligible_familiar ?? 0,
        uncertain: row?.eligible_uncertain ?? 0,
        known: row?.eligible_known ?? 0,
      },
    };
  }

  async reviewPace(input: { todayStart: Date; start7: Date; start30: Date }): Promise<ReviewPaceCounts> {
    const [reviewRow] = await this.rawRows<{
      reviews_total: number;
      reviews_today: number;
      reviews_7d: number;
      reviews_30d: number;
      active_days_30d: number;
    }>(sql`
      select
        count(*)::int as reviews_total,
        count(*) filter (where created_at >= ${input.todayStart})::int as reviews_today,
        count(*) filter (where created_at >= ${input.start7})::int as reviews_7d,
        count(*) filter (where created_at >= ${input.start30})::int as reviews_30d,
        count(distinct (created_at at time zone ${APP_TIME_ZONE})::date) filter (where created_at >= ${input.start30})::int as active_days_30d
      from term_reviews
    `);
    const [termRow] = await this.rawRows<{ terms_7d: number; terms_30d: number }>(sql`
      select
        count(*) filter (where created_at >= ${input.start7})::int as terms_7d,
        count(*) filter (where created_at >= ${input.start30})::int as terms_30d
      from terms
    `);
    return {
      reviewsTotal: reviewRow?.reviews_total ?? 0,
      reviewsToday: reviewRow?.reviews_today ?? 0,
      reviewsLast7Days: reviewRow?.reviews_7d ?? 0,
      reviewsLast30Days: reviewRow?.reviews_30d ?? 0,
      activeDaysLast30Days: reviewRow?.active_days_30d ?? 0,
      termsLast7Days: termRow?.terms_7d ?? 0,
      termsLast30Days: termRow?.terms_30d ?? 0,
    };
  }

  async reviewSpacing(): Promise<ReviewSpacingStats> {
    const [row] = await this.rawRows<{
      median_repeat_days: number | null;
      median_latency_hours: number | null;
      reviewed_once: number;
      reviewed_twice_or_more: number;
    }>(sql`
      with gaps as (
        select extract(epoch from (created_at - lag(created_at) over (partition by term_id order by created_at, id))) as seconds
        from term_reviews
      ), repeat as (
        select percentile_cont(0.5) within group (order by seconds / 86400.0) as median_days
        from gaps where seconds is not null
      ), latency as (
        select extract(epoch from (min(r.created_at) - min(e.created_at))) / 3600.0 as hours
        from encounters e
        join term_reviews r on r.term_id = e.term_id
        group by e.term_id
        having min(r.created_at) > min(e.created_at)
      ), per_term as (
        select term_id, count(*)::int as n from term_reviews group by term_id
      )
      select
        (select median_days from repeat) as median_repeat_days,
        (select percentile_cont(0.5) within group (order by hours) from latency) as median_latency_hours,
        (select count(*) from per_term where n = 1)::int as reviewed_once,
        (select count(*) from per_term where n >= 2)::int as reviewed_twice_or_more
    `);
    return {
      medianRepeatIntervalDays: row?.median_repeat_days ?? null,
      medianFirstReviewLatencyHours: row?.median_latency_hours ?? null,
      termsReviewedOnce: row?.reviewed_once ?? 0,
      termsReviewedTwiceOrMore: row?.reviewed_twice_or_more ?? 0,
    };
  }

  async reviewLeakage(sittingGapMinutes: number): Promise<ReviewLeakageStats> {
    const [row] = await this.rawRows<{
      same_day_repeats: number;
      same_sitting_repeats: number;
      median_seconds: number | null;
    }>(sql`
      with ordered as (
        select created_at - lag(created_at) over (order by created_at, id) as gap
        from term_reviews
      ), by_term as (
        select created_at - lag(created_at) over (partition by term_id order by created_at, id) as gap
        from term_reviews
      ), same_day as (
        select count(*)::int as n from (
          select row_number() over (partition by term_id, (created_at at time zone ${APP_TIME_ZONE})::date order by created_at, id) as rn
          from term_reviews
        ) ranked where rn > 1
      )
      select
        (select n from same_day) as same_day_repeats,
        (select count(*) from by_term where gap is not null and gap < make_interval(mins => ${sittingGapMinutes}))::int as same_sitting_repeats,
        (select percentile_cont(0.5) within group (order by extract(epoch from gap))
         from ordered where gap is not null and gap < make_interval(mins => ${sittingGapMinutes})) as median_seconds
    `);
    return {
      sameDayRepeats: row?.same_day_repeats ?? 0,
      sameSittingRepeats: row?.same_sitting_repeats ?? 0,
      medianSecondsPerReview: row?.median_seconds ?? null,
    };
  }

  /**
   * The rating ladder, low to high. `uncertain` outranks `familiar` because the
   * product asks "do you know the meaning?", not "does the word look familiar?".
   */
  private static readonly rank = sql`case recognition when 'unknown' then 0 when 'familiar' then 1 when 'uncertain' then 2 when 'known' then 3 end`;

  /** Daily review, curation, and movement counts for the recap window. */
  async recapCounts(start: Date, endExclusive: Date, sittingGapMinutes: number): Promise<RecapCounts> {
    const [reviewRows, termRows, captureRows, curatedRows, encounterRows, transitionRows, sessionRows] = await Promise.all([
      this.rawRows<{ day: string; reviews: number; review_terms: number; known: number }>(sql`
        select
          to_char(created_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day,
          count(*)::int as reviews,
          count(distinct term_id)::int as review_terms,
          count(*) filter (where recognition = 'known')::int as known
        from term_reviews
        where created_at >= ${start} and created_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; count: number }>(sql`
        select to_char(created_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day, count(*)::int as count
        from terms
        where created_at >= ${start} and created_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; count: number }>(sql`
        select to_char(uploaded_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day, count(*)::int as count
        from captures
        where uploaded_at >= ${start} and uploaded_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; count: number }>(sql`
        select to_char(curated_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day, count(*)::int as count
        from captures
        where curated_at is not null and curated_at >= ${start} and curated_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; count: number }>(sql`
        select to_char(created_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day, count(*)::int as count
        from encounters
        where created_at >= ${start} and created_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; up: number; flat: number; down: number; gained_known: number; lost_known: number }>(sql`
        with ranked as (
          select
            created_at,
            ${DrizzleStatsRepository.rank} as r,
            case lag(recognition) over (partition by term_id order by created_at, id)
              when 'unknown' then 0 when 'familiar' then 1 when 'uncertain' then 2 when 'known' then 3
            end as p
          from term_reviews
        )
        select
          to_char(created_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day,
          count(*) filter (where p is not null and r > p)::int as up,
          count(*) filter (where p is not null and r = p)::int as flat,
          count(*) filter (where p is not null and r < p)::int as down,
          count(*) filter (where p is not null and p <> 3 and r = 3)::int as gained_known,
          count(*) filter (where p is not null and p = 3 and r <> 3)::int as lost_known
        from ranked
        where created_at >= ${start} and created_at < ${endExclusive}
        group by 1
      `),
      this.rawRows<{ day: string; count: number }>(sql`
        with ordered as (
          select created_at, created_at - lag(created_at) over (order by created_at, id) as gap
          from term_reviews
        )
        select
          to_char(created_at at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day,
          count(*) filter (where gap is null or gap > make_interval(mins => ${sittingGapMinutes}))::int as count
        from ordered
        where created_at >= ${start} and created_at < ${endExclusive}
        group by 1
      `),
    ]);

    return {
      reviews: reviewRows.map((row) => ({ day: row.day, count: row.reviews })),
      reviewTerms: reviewRows.map((row) => ({ day: row.day, count: row.review_terms })),
      known: reviewRows.map((row) => ({ day: row.day, count: row.known })),
      newTerms: termRows,
      captures: captureRows,
      curated: curatedRows,
      encounters: encounterRows,
      transitions: transitionRows.map((row) => ({
        day: row.day,
        up: row.up,
        flat: row.flat,
        down: row.down,
        gainedKnown: row.gained_known,
        lostKnown: row.lost_known,
      })),
      sessions: sessionRows,
    };
  }

  /** Consecutive-day review runs, newest first. */
  async streakRuns(): Promise<StreakRun[]> {
    return this.rawRows<{ start: string; end: string; length: number }>(sql`
      with days as (
        select distinct (created_at at time zone ${APP_TIME_ZONE})::date as d
        from term_reviews
      ), grouped as (
        select d, d - (row_number() over (order by d))::int as grp
        from days
      )
      select min(d)::text as start, max(d)::text as end, count(*)::int as length
      from grouped
      group by grp
      order by max(d) desc
    `);
  }

  /**
   * Terms bucketed by the WIB day their 72-hour cooldown ends. Terms already
   * past the cooldown (or never reviewed) are reported as ready now.
   */
  async dueForecast(input: { now: Date; cooldownHours: number; horizon: Date }): Promise<DueForecastCounts> {
    const [summary] = await this.rawRows<{ never_reviewed: number; overdue: number; due_today: number }>(sql`
      with latest as (
        select distinct on (term_id) term_id
        from encounters
        order by term_id, created_at desc, id desc
      ), last_review as (
        select distinct on (term_id) term_id, created_at
        from term_reviews
        order by term_id, created_at desc, id desc
      ), due as (
        select l.term_id, lr.created_at + make_interval(hours => ${input.cooldownHours}) as due_at
        from latest l
        left join last_review lr using (term_id)
      )
      select
        count(*) filter (where due_at is null)::int as never_reviewed,
        count(*) filter (where due_at is not null and due_at <= ${input.now})::int as overdue,
        count(*) filter (where due_at > ${input.now} and (due_at at time zone ${APP_TIME_ZONE})::date = (${input.now} at time zone ${APP_TIME_ZONE})::date)::int as due_today
      from due
    `);
    const days = await this.rawRows<{ day: string; count: number }>(sql`
      with latest as (
        select distinct on (term_id) term_id
        from encounters
        order by term_id, created_at desc, id desc
      ), last_review as (
        select distinct on (term_id) term_id, created_at
        from term_reviews
        order by term_id, created_at desc, id desc
      )
      select
        to_char((lr.created_at + make_interval(hours => ${input.cooldownHours})) at time zone ${APP_TIME_ZONE}, 'YYYY-MM-DD') as day,
        count(*)::int as count
      from latest l
      join last_review lr using (term_id)
      where lr.created_at + make_interval(hours => ${input.cooldownHours}) > ${input.now}
        and lr.created_at + make_interval(hours => ${input.cooldownHours}) < ${input.horizon}
      group by 1
    `);
    return {
      neverReviewed: summary?.never_reviewed ?? 0,
      overdue: summary?.overdue ?? 0,
      dueToday: summary?.due_today ?? 0,
      days,
    };
  }

  /** All-time moves between consecutive ratings, as sparse matrix cells. */
  async recognitionTransitions(): Promise<RecognitionTransitionRow[]> {
    const rows = await this.rawRows<{ previous: Recognition; next: Recognition; moves: number }>(sql`
      with ranked as (
        select
          recognition,
          lag(recognition) over (partition by term_id order by created_at, id) as previous
        from term_reviews
      )
      select previous, recognition as next, count(*)::int as moves
      from ranked
      where previous is not null
      group by 1, 2
    `);
    return rows;
  }

  /** Rating moves per WIB Monday, for the trend chart. */
  async weeklyTransitions(start: Date, endExclusive: Date): Promise<WeeklyTransitionRow[]> {
    const rows = await this.rawRows<{ week_start: string; up: number; flat: number; down: number; gained_known: number; lost_known: number }>(sql`
      with ranked as (
        select
          created_at,
          ${DrizzleStatsRepository.rank} as r,
          case lag(recognition) over (partition by term_id order by created_at, id)
            when 'unknown' then 0 when 'familiar' then 1 when 'uncertain' then 2 when 'known' then 3
          end as p
        from term_reviews
      )
      select
        to_char(date_trunc('week', created_at at time zone ${APP_TIME_ZONE}), 'YYYY-MM-DD') as week_start,
        count(*) filter (where p is not null and r > p)::int as up,
        count(*) filter (where p is not null and r = p)::int as flat,
        count(*) filter (where p is not null and r < p)::int as down,
        count(*) filter (where p is not null and p <> 3 and r = 3)::int as gained_known,
        count(*) filter (where p is not null and p = 3 and r <> 3)::int as lost_known
      from ranked
      where p is not null and created_at >= ${start} and created_at < ${endExclusive}
      group by 1
      order by 1
    `);
    return rows.map((row) => ({
      weekStart: row.week_start,
      up: row.up,
      flat: row.flat,
      down: row.down,
      gainedKnown: row.gained_known,
      lostKnown: row.lost_known,
    }));
  }

  /** Review volume by WIB hour of day. */
  async reviewHours(start: Date): Promise<ReviewHourRow[]> {
    return this.rawRows<ReviewHourRow>(sql`
      select
        extract(hour from (created_at at time zone ${APP_TIME_ZONE}))::int as hour,
        count(*)::int as reviews
      from term_reviews
      where created_at >= ${start}
      group by 1
      order by 1
    `);
  }

  /** Terms reviewed at least `minReviews` times whose latest rating is still not `known`. */
  async troubleTerms(input: { minReviews: number; limit: number }): Promise<TroubleTermRow[]> {
    const rows = await this.rawRows<{
      term_id: string;
      canonical_form: string;
      part_of_speech: string;
      reviews: number;
      latest_recognition: Recognition;
      last_reviewed_at: Date | string;
    }>(sql`
      with per_term as (
        select term_id, count(*)::int as reviews, max(created_at) as last_reviewed_at
        from term_reviews
        group by 1
        having count(*) >= ${input.minReviews}
      ), latest as (
        select distinct on (term_id) term_id, recognition
        from term_reviews
        order by term_id, created_at desc, id desc
      )
      select
        t.id as term_id,
        t.canonical_form,
        t.part_of_speech,
        p.reviews,
        l.recognition as latest_recognition,
        p.last_reviewed_at
      from per_term p
      join terms t on t.id = p.term_id
      join latest l on l.term_id = p.term_id
      where l.recognition <> 'known'
      order by p.reviews desc, p.last_reviewed_at desc
      limit ${input.limit}
    `);
    return rows.map((row) => ({
      termId: row.term_id,
      canonicalForm: row.canonical_form,
      partOfSpeech: row.part_of_speech,
      reviews: row.reviews,
      latestRecognition: row.latest_recognition,
      lastReviewedAt: row.last_reviewed_at instanceof Date ? row.last_reviewed_at : new Date(row.last_reviewed_at),
    }));
  }
}

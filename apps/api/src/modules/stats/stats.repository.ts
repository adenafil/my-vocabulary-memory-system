import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql, type AnyColumn, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureSessions, encounters, termListState, termReviews, terms } from "../../db/schema";
import { AppError } from "../../http/errors";
import type { CaptureStatus } from "../captures/capture.repository";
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
  eligibleByRecognition: Record<Recognition | "not_assessed", number>;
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

export interface StatsRepository {
  countCapturesByStatus(): Promise<Record<CaptureStatus, number>>;
  countTerms(): Promise<number>;
  countEncounters(): Promise<number>;
  termAggregates(): Promise<TermAggregate[]>;
  getTermListRevision(): Promise<number>;
  listTermPage(input: { sort: TermPageSort; seed?: string; limit: number; cursor?: TermPageCursor }): Promise<TermPageRow[]>;
  ratedEncounters(): Promise<RatedEncounter[]>;
  ratedEncountersForTerms(termIds: string[]): Promise<RatedEncounter[]>;
  latestEncountersForTerms(termIds: string[]): Promise<TermEncounterExcerpt[]>;
  countDistinctSources(): Promise<{ titles: number; types: number }>;
  activityCounts(start: Date, endExclusive: Date): Promise<ActivityCounts>;
  reviewQueueSnapshot(cutoff: Date): Promise<ReviewQueueSnapshot>;
  reviewPace(input: { todayStart: Date; start7: Date; start30: Date }): Promise<ReviewPaceCounts>;
  reviewSpacing(): Promise<ReviewSpacingStats>;
  reviewLeakage(sittingGapMinutes: number): Promise<ReviewLeakageStats>;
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

  async countCapturesByStatus(): Promise<Record<CaptureStatus, number>> {
    const rows = await this.db
      .select({ status: captures.status, count: sql<number>`count(*)::int` })
      .from(captures)
      .groupBy(captures.status);
    const counts: Record<CaptureStatus, number> = { inbox: 0, in_progress: 0, curated: 0, archived: 0 };
    for (const row of rows) counts[row.status] = row.count;
    return counts;
  }

  async countTerms(): Promise<number> {
    const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(terms);
    return row?.count ?? 0;
  }

  async getTermListRevision(): Promise<number> {
    const [row] = await this.db.select({ revision: termListState.revision }).from(termListState).where(eq(termListState.id, 1)).limit(1);
    return row?.revision ?? 0;
  }

  async countEncounters(): Promise<number> {
    const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(encounters);
    return row?.count ?? 0;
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

  async countDistinctSources(): Promise<{ titles: number; types: number }> {
    const [row] = await this.db.select({
      titles: sql<number>`count(distinct coalesce(${captures.sourceTitle}, ${captureSessions.sourceTitle}))::int`,
      types: sql<number>`count(distinct coalesce(${captures.sourceType}, ${captureSessions.sourceType}))::int`,
    }).from(captures)
      .leftJoin(captureSessions, eq(captures.captureSessionId, captureSessions.id));
    return { titles: row?.titles ?? 0, types: row?.types ?? 0 };
  }

  async activityCounts(start: Date, endExclusive: Date): Promise<ActivityCounts> {
    const day = (column: SQLWrapper) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;
    const [captureRows, curated, termRows, encounterRows, reviewRows] = await Promise.all([
      this.db
        .select({ day: day(captures.uploadedAt).as("day"), count: sql<number>`count(*)::int` })
        .from(captures)
        .where(sql`${captures.uploadedAt} >= ${start} and ${captures.uploadedAt} < ${endExclusive}`)
        .groupBy(sql`to_char(${captures.uploadedAt} at time zone 'UTC', 'YYYY-MM-DD')`),
      this.db
        .select({ day: day(captures.curatedAt).as("day"), count: sql<number>`count(*)::int` })
        .from(captures)
        .where(sql`${captures.curatedAt} is not null and ${captures.curatedAt} >= ${start} and ${captures.curatedAt} < ${endExclusive}`)
        .groupBy(sql`to_char(${captures.curatedAt} at time zone 'UTC', 'YYYY-MM-DD')`),
      this.db
        .select({ day: day(terms.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(terms)
        .where(sql`${terms.createdAt} >= ${start} and ${terms.createdAt} < ${endExclusive}`)
        .groupBy(sql`to_char(${terms.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`),
      this.db
        .select({ day: day(encounters.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(encounters)
        .where(sql`${encounters.createdAt} >= ${start} and ${encounters.createdAt} < ${endExclusive}`)
        .groupBy(sql`to_char(${encounters.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`),
      this.db
        .select({ day: day(termReviews.createdAt).as("day"), count: sql<number>`count(*)::int` })
        .from(termReviews)
        .where(sql`${termReviews.createdAt} >= ${start} and ${termReviews.createdAt} < ${endExclusive}`)
        .groupBy(sql`to_char(${termReviews.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`),
    ]);
    return { captures: captureRows, curated, terms: termRows, encounters: encounterRows, reviews: reviewRows };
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
      eligible_not_assessed: number;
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
        count(*) filter (where (reviewed_at is null or reviewed_at <= ${cutoff}) and recognition is null)::int as eligible_not_assessed,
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
        not_assessed: row?.eligible_not_assessed ?? 0,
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
        count(distinct (created_at at time zone 'UTC')::date) filter (where created_at >= ${input.start30})::int as active_days_30d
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
          select row_number() over (partition by term_id, (created_at at time zone 'UTC')::date order by created_at, id) as rn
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
}

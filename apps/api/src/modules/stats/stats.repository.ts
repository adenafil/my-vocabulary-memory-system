import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql, type AnyColumn, type SQLWrapper } from "drizzle-orm";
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
}

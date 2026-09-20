import { eq, sql, type SQLWrapper } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureSessions, encounters, termReviews, terms } from "../../db/schema";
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
  ratedEncounters(): Promise<RatedEncounter[]>;
  countDistinctSources(): Promise<{ titles: number; types: number }>;
  activityCounts(start: Date, endExclusive: Date): Promise<ActivityCounts>;
}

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

  async countEncounters(): Promise<number> {
    const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(encounters);
    return row?.count ?? 0;
  }

  async termAggregates(): Promise<TermAggregate[]> {
    return this.db
      .select({
        termId: encounters.termId,
        canonicalForm: terms.canonicalForm,
        normalizedForm: terms.normalizedForm,
        partOfSpeech: terms.partOfSpeech,
        encounterCount: sql<number>`count(${encounters.id})::int`,
        firstSeen: sql<Date | null>`min(${encounters.createdAt})`,
        lastSeen: sql<Date | null>`max(${encounters.createdAt})`,
      })
      .from(encounters)
      .innerJoin(terms, sql`${terms.id} = ${encounters.termId}`)
      .groupBy(encounters.termId, terms.canonicalForm, terms.normalizedForm, terms.partOfSpeech);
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

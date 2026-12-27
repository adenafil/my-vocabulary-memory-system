import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureThreadItems, encounters, termReviews, terms } from "../../db/schema";
import type { NewTermReview, TermReviewRecord } from "../../db/schema";
import type { recognitionValues } from "../../db/schema";
import type { ThreadItemSummary } from "../encounters/encounter.repository";

type Recognition = (typeof recognitionValues)[number];

export type ReviewWithContext = TermReviewRecord & {
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "partOfSpeech">;
  encounter: Pick<
    typeof encounters.$inferSelect,
    "id" | "surfaceForm" | "meaningInContext" | "recognition" | "createdAt"
  > | null;
};

export type ReviewableTermSummary = {
  termId: string;
  /** Latest encounter recognition; every encounter is rated, unrated saves land on `unknown`. */
  recognition: Recognition;
  lastReviewedAt: Date | null;
};

export type NextReviewCandidate = {
  encounter: typeof encounters.$inferSelect;
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "partOfSpeech" | "generalNote">;
  threadItem: ThreadItemSummary | null;
  capture: Pick<
    typeof captures.$inferSelect,
    | "id" | "status" | "kind" | "textContent" | "objectKey" | "contextText" | "translation"
    | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl"
    | "subtitleStartMs" | "subtitleEndMs" | "uploadedAt"
  >;
};

/** Small counters for the review page header, without loading the whole queue. */
export type ReviewProgressCounts = {
  today: number;
  eligible: number;
  neverReviewed: number;
};

export interface ReviewRepository {
  create(input: NewTermReview): Promise<TermReviewRecord>;
  listByTerm(termId: string): Promise<ReviewWithContext[]>;
  listReviewableTerms(input?: { captureSessionId?: string }): Promise<ReviewableTermSummary[]>;
  randomEncounter(termId: string, recognition: Recognition, seed?: string, captureSessionId?: string): Promise<NextReviewCandidate | null>;
  progressCounts(input: { dayStart: Date; dayEnd: Date; cutoff: Date }): Promise<ReviewProgressCounts>;
}

export class DrizzleReviewRepository implements ReviewRepository {
  constructor(private readonly db: Database) {}

  async create(input: NewTermReview): Promise<TermReviewRecord> {
    const [record] = await this.db.insert(termReviews).values(input).returning();
    if (!record) throw new Error("Review insert did not return the created record.");
    return record;
  }

  async listByTerm(termId: string): Promise<ReviewWithContext[]> {
    const rows = await this.db
      .select({ review: termReviews, term: { id: terms.id, canonicalForm: terms.canonicalForm, partOfSpeech: terms.partOfSpeech }, encounter: { id: encounters.id, surfaceForm: encounters.surfaceForm, meaningInContext: encounters.meaningInContext, recognition: encounters.recognition, createdAt: encounters.createdAt } })
      .from(termReviews)
      .innerJoin(terms, eq(termReviews.termId, terms.id))
      .leftJoin(encounters, eq(termReviews.encounterId, encounters.id))
      .where(eq(termReviews.termId, termId))
      .orderBy(desc(termReviews.createdAt), desc(termReviews.id));
    return rows.map(({ review, term, encounter }) => {
      if (!encounter || typeof encounter.id !== "string") return { ...review, term, encounter: null };
      return {
        ...review,
        term,
        encounter: {
          id: encounter.id,
          surfaceForm: encounter.surfaceForm ?? null,
          meaningInContext: encounter.meaningInContext ?? null,
          recognition: encounter.recognition ?? null,
          createdAt: encounter.createdAt ?? new Date(0),
        },
      };
    });
  }

  async listReviewableTerms(input: { captureSessionId?: string } = {}): Promise<ReviewableTermSummary[]> {
    const latestEncounters = input.captureSessionId
      ? this.db
        .selectDistinctOn([encounters.termId], { termId: encounters.termId, recognition: encounters.recognition })
        .from(encounters)
        .innerJoin(captures, eq(encounters.captureId, captures.id))
        .where(eq(captures.captureSessionId, input.captureSessionId))
        .orderBy(encounters.termId, desc(encounters.createdAt), desc(encounters.id))
      : this.db
        .selectDistinctOn([encounters.termId], { termId: encounters.termId, recognition: encounters.recognition })
        .from(encounters)
        .orderBy(encounters.termId, desc(encounters.createdAt), desc(encounters.id));
    const [latestEncounterRows, reviews] = await Promise.all([
      latestEncounters,
      this.db
        .selectDistinctOn([termReviews.termId], { termId: termReviews.termId, createdAt: termReviews.createdAt })
        .from(termReviews)
        .orderBy(termReviews.termId, desc(termReviews.createdAt), desc(termReviews.id)),
    ]);

    const latestReviewAt = new Map(reviews.map(row => [row.termId, row.createdAt]));
    return latestEncounterRows.map(row =>
      ({ termId: row.termId, recognition: row.recognition, lastReviewedAt: latestReviewAt.get(row.termId) ?? null }),
    );
  }

  async randomEncounter(termId: string, recognition: Recognition, seed?: string, captureSessionId?: string): Promise<NextReviewCandidate | null> {
    const trimmedSeed = seed?.trim() || undefined;
    const [row] = await this.db
      .select({
        encounter: encounters,
        term: { id: terms.id, canonicalForm: terms.canonicalForm, partOfSpeech: terms.partOfSpeech, generalNote: terms.generalNote },
        capture: {
          id: captures.id,
          status: captures.status,
          kind: captures.kind,
          textContent: captures.textContent,
          objectKey: captures.objectKey,
          contextText: captures.contextText,
          translation: captures.translation,
          sourceType: captures.sourceType,
          sourceTitle: captures.sourceTitle,
          sourceDetail: captures.sourceDetail,
          sourceUrl: captures.sourceUrl,
          subtitleStartMs: captures.subtitleStartMs,
          subtitleEndMs: captures.subtitleEndMs,
          uploadedAt: captures.uploadedAt,
        },
        threadItem: {
          id: captureThreadItems.id,
          position: captureThreadItems.position,
          text: captureThreadItems.text,
        },
      })
      .from(encounters)
      .innerJoin(terms, eq(encounters.termId, terms.id))
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .leftJoin(captureThreadItems, eq(encounters.threadItemId, captureThreadItems.id))
      .where(and(
        eq(encounters.termId, termId),
        eq(encounters.recognition, recognition),
        captureSessionId ? eq(captures.captureSessionId, captureSessionId) : undefined,
      ))
      .orderBy(
        ...(trimmedSeed
          ? [sql`md5(${trimmedSeed} || ${encounters.id}) ASC`, asc(encounters.id)] as const
          : [sql`random()`] as const),
      )
      .limit(1);
    if (!row) return null;
    const { threadItem } = row;
    return {
      ...row,
      threadItem: threadItem?.id && threadItem.position !== null && threadItem.text !== null
        ? { id: threadItem.id, position: threadItem.position, text: threadItem.text }
        : null,
    };
  }

  async progressCounts(input: { dayStart: Date; dayEnd: Date; cutoff: Date }): Promise<ReviewProgressCounts> {
    const [row] = await this.db.execute(sql`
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
        (select count(*) from term_reviews
          where created_at >= ${input.dayStart} and created_at < ${input.dayEnd})::int as today,
        count(*) filter (where lr.created_at is null or lr.created_at <= ${input.cutoff})::int as eligible,
        count(*) filter (where lr.created_at is null)::int as never_reviewed
      from latest l
      left join last_review lr using (term_id)
    `) as Array<{ today: number; eligible: number; never_reviewed: number }>;
    return {
      today: row?.today ?? 0,
      eligible: row?.eligible ?? 0,
      neverReviewed: row?.never_reviewed ?? 0,
    };
  }
}

import { desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, encounters, termReviews, terms } from "../../db/schema";
import type { NewTermReview, TermReviewRecord } from "../../db/schema";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export type ReviewWithContext = TermReviewRecord & {
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "partOfSpeech">;
  encounter: Pick<
    typeof encounters.$inferSelect,
    "id" | "surfaceForm" | "meaningInContext" | "recognition" | "createdAt"
  > | null;
};

export type NextReviewCandidate = {
  encounter: typeof encounters.$inferSelect;
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "partOfSpeech">;
  capture: Pick<
    typeof captures.$inferSelect,
    | "id" | "status" | "kind" | "textContent" | "objectKey" | "thumbnailObjectKey" | "contextText"
    | "sourceType" | "sourceTitle" | "sourceDetail" | "uploadedAt"
  >;
};

export interface ReviewRepository {
  create(input: NewTermReview): Promise<TermReviewRecord>;
  listByTerm(termId: string): Promise<ReviewWithContext[]>;
  randomCandidate(recognitions?: Recognition[]): Promise<NextReviewCandidate | null>;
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

  async randomCandidate(recognitions?: Recognition[]): Promise<NextReviewCandidate | null> {
    const rated = await this.db
      .select({ termId: encounters.termId, recognition: encounters.recognition, createdAt: encounters.createdAt, id: encounters.id })
      .from(encounters)
      .where(isNotNull(encounters.recognition))
      .orderBy(encounters.termId, encounters.createdAt, encounters.id);
    const latest = new Map<string, Recognition>();
    for (const row of rated) {
      if (row.recognition) latest.set(row.termId, row.recognition);
    }
    const pool = [...latest.entries()]
      .filter(([, recognition]) => !recognitions?.length || recognitions.includes(recognition))
      .map(([termId]) => termId);
    if (pool.length === 0) return null;
    const termId = pool[Math.floor(Math.random() * pool.length)]!;
    const [row] = await this.db
      .select({
        encounter: encounters,
        term: { id: terms.id, canonicalForm: terms.canonicalForm, partOfSpeech: terms.partOfSpeech },
        capture: {
          id: captures.id,
          status: captures.status,
          kind: captures.kind,
          textContent: captures.textContent,
          objectKey: captures.objectKey,
          thumbnailObjectKey: captures.thumbnailObjectKey,
          contextText: captures.contextText,
          sourceType: captures.sourceType,
          sourceTitle: captures.sourceTitle,
          sourceDetail: captures.sourceDetail,
          uploadedAt: captures.uploadedAt,
        },
      })
      .from(encounters)
      .innerJoin(terms, eq(encounters.termId, terms.id))
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .where(eq(encounters.termId, termId))
      .orderBy(sql`random()`)
      .limit(1);
    return row ?? null;
  }
}

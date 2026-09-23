import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { encounters, termReviews, terms } from "../../db/schema";

export type TermRecord = typeof terms.$inferSelect;
export type NewTerm = typeof terms.$inferInsert;
export type TermMergeResult = { term: TermRecord; movedEncounters: number; movedReviews: number };

export interface TermRepository {
  create(input: NewTerm): Promise<TermRecord>;
  findById(id: string): Promise<TermRecord | null>;
  findByNormalizedFormAndPos(normalizedForm: string, partOfSpeech: string): Promise<TermRecord | null>;
  update(id: string, input: Partial<Pick<TermRecord, "canonicalForm" | "normalizedForm" | "partOfSpeech" | "generalNote">>): Promise<TermRecord | null>;
  delete(id: string): Promise<boolean>;
  merge(sourceId: string, targetId: string, generalNote: string | null): Promise<TermMergeResult | null>;
  search(query: string, limit: number): Promise<TermRecord[]>;
}

export class DrizzleTermRepository implements TermRepository {
  constructor(private readonly db: Database) {}

  async create(input: NewTerm): Promise<TermRecord> {
    const [record] = await this.db.insert(terms).values(input).returning();
    if (!record) throw new Error("Term insert did not return the created record.");
    return record;
  }

  async findById(id: string): Promise<TermRecord | null> {
    const [record] = await this.db.select().from(terms).where(eq(terms.id, id)).limit(1);
    return record ?? null;
  }

  async update(id: string, input: Partial<Pick<TermRecord, "canonicalForm" | "normalizedForm" | "partOfSpeech" | "generalNote">>): Promise<TermRecord | null> {
    const [record] = await this.db
      .update(terms)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(terms.id, id))
      .returning();
    return record ?? null;
  }

  async findByNormalizedFormAndPos(normalizedForm: string, partOfSpeech: string): Promise<TermRecord | null> {
    const [record] = await this.db
      .select()
      .from(terms)
      .where(and(eq(terms.normalizedForm, normalizedForm), eq(terms.partOfSpeech, partOfSpeech)))
      .limit(1);
    return record ?? null;
  }

  async delete(id: string): Promise<boolean> {
    const deleted = await this.db.delete(terms).where(eq(terms.id, id)).returning({ id: terms.id });
    return deleted.length > 0;
  }

  async merge(sourceId: string, targetId: string, generalNote: string | null): Promise<TermMergeResult | null> {
    return this.db.transaction(async (tx) => {
      const [source] = await tx.select().from(terms).where(eq(terms.id, sourceId)).limit(1);
      const [target] = await tx.select().from(terms).where(eq(terms.id, targetId)).limit(1);
      if (!source || !target) return null;
      const movedEncounters = await tx
        .update(encounters)
        .set({ termId: targetId, updatedAt: new Date() })
        .where(eq(encounters.termId, sourceId))
        .returning({ id: encounters.id });
      const movedReviews = await tx
        .update(termReviews)
        .set({ termId: targetId })
        .where(eq(termReviews.termId, sourceId))
        .returning({ id: termReviews.id });
      const [updated] = await tx
        .update(terms)
        .set({ generalNote, updatedAt: new Date() })
        .where(eq(terms.id, targetId))
        .returning();
      if (!updated) return null;
      await tx.delete(terms).where(eq(terms.id, sourceId));
      return { term: updated, movedEncounters: movedEncounters.length, movedReviews: movedReviews.length };
    });
  }

  async search(query: string, limit: number): Promise<TermRecord[]> {
    if (!query) {
      return this.db.select().from(terms).orderBy(asc(terms.canonicalForm)).limit(limit);
    }
    const escapedQuery = escapeLikePattern(query);
    const prefixPattern = `${escapedQuery}%`;
    const pattern = `%${escapedQuery}%`;
    const encounterMatch = sql`exists (select 1 from ${encounters} where ${encounters.termId} = ${terms.id} and (${ilike(encounters.surfaceForm, pattern)} or ${ilike(encounters.meaningInContext, pattern)}))`;
    const relevance = sql<number>`case
      when ${terms.normalizedForm} = ${query} then 0
      when ${ilike(terms.normalizedForm, prefixPattern)} or ${ilike(terms.canonicalForm, prefixPattern)} then 1
      when ${ilike(terms.normalizedForm, pattern)} or ${ilike(terms.canonicalForm, pattern)} then 2
      else 3
    end`;
    return this.db
      .select()
      .from(terms)
      .where(or(ilike(terms.canonicalForm, pattern), ilike(terms.normalizedForm, pattern), encounterMatch))
      .orderBy(relevance, asc(terms.canonicalForm))
      .limit(limit);
  }
}

function escapeLikePattern(query: string): string {
  return query.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

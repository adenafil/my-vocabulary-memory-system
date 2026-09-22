import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { encounters, terms } from "../../db/schema";

export type TermRecord = typeof terms.$inferSelect;
export type NewTerm = typeof terms.$inferInsert;

export interface TermRepository {
  create(input: NewTerm): Promise<TermRecord>;
  findById(id: string): Promise<TermRecord | null>;
  findByNormalizedFormAndPos(normalizedForm: string, partOfSpeech: string): Promise<TermRecord | null>;
  update(id: string, input: Partial<Pick<TermRecord, "canonicalForm" | "normalizedForm" | "partOfSpeech" | "generalNote">>): Promise<TermRecord | null>;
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

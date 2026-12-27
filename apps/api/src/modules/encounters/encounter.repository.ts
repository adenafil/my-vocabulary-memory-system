import { and, asc, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureThreadItems, encounters, termReviews, terms } from "../../db/schema";

export type EncounterRecord = typeof encounters.$inferSelect;
export type NewEncounter = typeof encounters.$inferInsert;
export type UpdateEncounter = Partial<Pick<EncounterRecord, "surfaceForm" | "meaningInContext" | "recognition" | "note" | "termId">>;
export type EncounterSortOrder = "asc" | "desc";

export type EncounterWithTerm = EncounterRecord & {
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech" | "generalNote">;
};

export type ThreadItemSummary = {
  id: string;
  position: number;
  text: string;
};

export type EncounterWithCapture = EncounterRecord & {
  capture: Pick<
    typeof captures.$inferSelect,
    | "id" | "status" | "kind" | "textContent" | "objectKey" | "contextText" | "translation"
    | "personalNote" | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl"
    | "subtitleStartMs" | "subtitleEndMs"
    | "encounteredAt" | "uploadedAt" | "curatedAt"
  >;
  threadItem: ThreadItemSummary | null;
};

export interface EncounterRepository {
  create(input: NewEncounter): Promise<EncounterRecord>;
  findById(id: string): Promise<EncounterRecord | null>;
  update(id: string, input: UpdateEncounter): Promise<EncounterRecord | null>;
  reassign(id: string, input: UpdateEncounter & { termId: string }): Promise<EncounterRecord | null>;
  delete(id: string): Promise<boolean>;
  listByCapture(captureId: string): Promise<EncounterWithTerm[]>;
  listByCaptures(captureIds: string[]): Promise<Array<EncounterWithTerm & { captureId: string }>>;
  listByTerm(termId: string, order?: EncounterSortOrder): Promise<EncounterWithCapture[]>;
  /** Distinct contextual meanings recorded for a term, excluding one encounter. */
  listOtherMeanings(termId: string, excludeEncounterId: string, limit: number): Promise<Array<{ meaningInContext: string | null }>>;
}

export class DrizzleEncounterRepository implements EncounterRepository {
  constructor(private readonly db: Database) {}
  async create(input: NewEncounter): Promise<EncounterRecord> {
    const [record] = await this.db.insert(encounters).values(input).returning();
    if (!record) throw new Error("Encounter insert did not return the created record.");
    return record;
  }
  async findById(id: string): Promise<EncounterRecord | null> {
    const [record] = await this.db.select().from(encounters).where(eq(encounters.id, id)).limit(1);
    return record ?? null;
  }
  async update(id: string, input: UpdateEncounter): Promise<EncounterRecord | null> {
    const [record] = await this.db.update(encounters).set({ ...input, updatedAt: new Date() }).where(eq(encounters.id, id)).returning();
    return record ?? null;
  }
  async reassign(id: string, input: UpdateEncounter & { termId: string }): Promise<EncounterRecord | null> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx.update(encounters).set({ ...input, updatedAt: new Date() }).where(eq(encounters.id, id)).returning();
      if (!updated) return null;
      await tx.update(termReviews).set({ termId: input.termId }).where(eq(termReviews.encounterId, id));
      return updated;
    });
  }
  async delete(id: string): Promise<boolean> {
    const deleted = await this.db.delete(encounters).where(eq(encounters.id, id)).returning({ id: encounters.id });
    return deleted.length > 0;
  }
  async listByCapture(captureId: string): Promise<EncounterWithTerm[]> {
    const rows = await this.db.select({ encounter: encounters, term: {
      id: terms.id,
      canonicalForm: terms.canonicalForm,
      normalizedForm: terms.normalizedForm,
      partOfSpeech: terms.partOfSpeech,
      generalNote: terms.generalNote,
    } }).from(encounters).innerJoin(terms, eq(encounters.termId, terms.id)).where(eq(encounters.captureId, captureId));
    return rows.map(({ encounter, term }) => ({ ...encounter, term }));
  }

  async listByCaptures(captureIds: string[]): Promise<Array<EncounterWithTerm & { captureId: string }>> {
    if (captureIds.length === 0) return [];
    const rows = await this.db.select({ encounter: encounters, term: {
      id: terms.id,
      canonicalForm: terms.canonicalForm,
      normalizedForm: terms.normalizedForm,
      partOfSpeech: terms.partOfSpeech,
      generalNote: terms.generalNote,
    } }).from(encounters).innerJoin(terms, eq(encounters.termId, terms.id)).where(inArray(encounters.captureId, captureIds)).orderBy(asc(encounters.createdAt), asc(encounters.id));
    return rows.map(({ encounter, term }) => ({ ...encounter, term }));
  }

  async listByTerm(termId: string, order: EncounterSortOrder = "asc"): Promise<EncounterWithCapture[]> {
    const orderBy = order === "desc"
      ? [desc(encounters.createdAt), desc(encounters.id)]
      : [asc(encounters.createdAt), asc(encounters.id)];
    const rows = await this.db.select({
      encounter: encounters,
      capture: {
        id: captures.id,
        status: captures.status,
        kind: captures.kind,
        textContent: captures.textContent,
        objectKey: captures.objectKey,
        contextText: captures.contextText,
        translation: captures.translation,
        personalNote: captures.personalNote,
        sourceType: captures.sourceType,
        sourceTitle: captures.sourceTitle,
        sourceDetail: captures.sourceDetail,
        sourceUrl: captures.sourceUrl,
        subtitleStartMs: captures.subtitleStartMs,
        subtitleEndMs: captures.subtitleEndMs,
        encounteredAt: captures.encounteredAt,
        uploadedAt: captures.uploadedAt,
        curatedAt: captures.curatedAt,
      },
      threadItem: {
        id: captureThreadItems.id,
        position: captureThreadItems.position,
        text: captureThreadItems.text,
      },
    })
      .from(encounters)
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .leftJoin(captureThreadItems, eq(encounters.threadItemId, captureThreadItems.id))
      .where(eq(encounters.termId, termId))
      .orderBy(...orderBy);
    return rows.map(({ encounter, capture, threadItem }) => ({
      ...encounter,
      capture,
      threadItem: threadItem?.id && threadItem.position !== null && threadItem.text !== null
        ? { id: threadItem.id, position: threadItem.position, text: threadItem.text }
        : null,
    }));
  }

  async listOtherMeanings(termId: string, excludeEncounterId: string, limit: number): Promise<Array<{ meaningInContext: string | null }>> {
    return this.db
      .select({ meaningInContext: encounters.meaningInContext })
      .from(encounters)
      .where(and(
        eq(encounters.termId, termId),
        ne(encounters.id, excludeEncounterId),
        isNotNull(encounters.meaningInContext),
        ne(encounters.meaningInContext, ""),
      ))
      .groupBy(encounters.meaningInContext)
      .orderBy(asc(encounters.meaningInContext))
      .limit(limit);
  }
}

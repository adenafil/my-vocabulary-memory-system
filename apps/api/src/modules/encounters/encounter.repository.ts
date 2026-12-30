import { and, asc, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureThreadItems, encounters, termReviews, terms } from "../../db/schema";

export type EncounterRecord = typeof encounters.$inferSelect;
export type NewEncounter = typeof encounters.$inferInsert;
export type UpdateEncounter = Partial<Pick<EncounterRecord, "surfaceForm" | "meaningInContext" | "recognition" | "note" | "termId">>;
export type EncounterSortOrder = "asc" | "desc";

export type ImportEncounterItem = {
  termId: string | null;
  canonicalForm: string;
  normalizedForm: string;
  partOfSpeech: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: EncounterRecord["recognition"];
  note: string | null;
};

export type ImportEncountersInput = {
  captureId: string;
  captureMediaId: string | null;
  threadItemId: string | null;
  translation: string | null;
  items: ImportEncounterItem[];
};

export type ImportEncounterItemResult = {
  canonicalForm: string;
  termId: string;
  termStatus: "created" | "reused";
  encounterId: string | null;
  encounterStatus: "created" | "skipped";
};

export type ImportEncountersResult = {
  createdTerms: number;
  reusedTerms: number;
  createdEncounters: number;
  skipped: number;
  translationSaved: boolean;
  items: ImportEncounterItemResult[];
};

function encounterAnchorKey(termId: string, captureMediaId: string | null, threadItemId: string | null): string {
  return `${termId}|${captureMediaId ?? ""}|${threadItemId ?? ""}`;
}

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
  importBatch(input: ImportEncountersInput): Promise<ImportEncountersResult>;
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
  async importBatch(input: ImportEncountersInput): Promise<ImportEncountersResult> {
    return this.db.transaction(async (tx) => {
      const existing = await tx
        .select({ termId: encounters.termId, captureMediaId: encounters.captureMediaId, threadItemId: encounters.threadItemId })
        .from(encounters)
        .where(eq(encounters.captureId, input.captureId));
      const seen = new Set(existing.map((row) => encounterAnchorKey(row.termId, row.captureMediaId, row.threadItemId)));
      const result: ImportEncountersResult = { createdTerms: 0, reusedTerms: 0, createdEncounters: 0, skipped: 0, translationSaved: false, items: [] };

      for (const item of input.items) {
        let termId = item.termId;
        let termStatus: "created" | "reused" = "reused";
        if (termId) {
          const [existingTerm] = await tx.select({ id: terms.id }).from(terms).where(eq(terms.id, termId)).limit(1);
          if (!existingTerm) throw new Error("Term was not found during import.");
        } else {
          const [existingTerm] = await tx
            .select({ id: terms.id })
            .from(terms)
            .where(and(eq(terms.normalizedForm, item.normalizedForm), eq(terms.partOfSpeech, item.partOfSpeech)))
            .limit(1);
          if (existingTerm) {
            termId = existingTerm.id;
          } else {
            termId = crypto.randomUUID();
            await tx.insert(terms).values({
              id: termId,
              canonicalForm: item.canonicalForm,
              normalizedForm: item.normalizedForm,
              partOfSpeech: item.partOfSpeech,
            });
            termStatus = "created";
            result.createdTerms += 1;
          }
        }
        if (termStatus === "reused") result.reusedTerms += 1;

        const anchorKey = encounterAnchorKey(termId, input.captureMediaId, input.threadItemId);
        if (seen.has(anchorKey)) {
          result.skipped += 1;
          result.items.push({ canonicalForm: item.canonicalForm, termId, termStatus, encounterId: null, encounterStatus: "skipped" });
          continue;
        }

        const encounterId = crypto.randomUUID();
        await tx.insert(encounters).values({
          id: encounterId,
          captureId: input.captureId,
          captureMediaId: input.captureMediaId,
          threadItemId: input.threadItemId,
          termId,
          surfaceForm: item.surfaceForm,
          meaningInContext: item.meaningInContext,
          recognition: item.recognition,
          note: item.note,
        });
        seen.add(anchorKey);
        result.createdEncounters += 1;
        result.items.push({ canonicalForm: item.canonicalForm, termId, termStatus, encounterId, encounterStatus: "created" });
      }

      if (input.translation !== null) {
        const now = new Date();
        if (input.threadItemId) {
          await tx
            .update(captureThreadItems)
            .set({ translation: input.translation, updatedAt: now })
            .where(and(eq(captureThreadItems.id, input.threadItemId), eq(captureThreadItems.captureId, input.captureId)));
          await tx.update(captures).set({ updatedAt: now }).where(eq(captures.id, input.captureId));
        } else {
          await tx.update(captures).set({ translation: input.translation, updatedAt: now }).where(eq(captures.id, input.captureId));
        }
        result.translationSaved = true;
      }

      return result;
    });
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

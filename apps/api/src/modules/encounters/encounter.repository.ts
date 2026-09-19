import { eq } from "drizzle-orm";
import type { Database } from "../../db/client";
import { encounters, terms } from "../../db/schema";

export type EncounterRecord = typeof encounters.$inferSelect;
export type NewEncounter = typeof encounters.$inferInsert;
export type UpdateEncounter = Partial<Pick<EncounterRecord, "surfaceForm" | "meaningInContext" | "recognition" | "note">>;

export type EncounterWithTerm = EncounterRecord & {
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech">;
};

export interface EncounterRepository {
  create(input: NewEncounter): Promise<EncounterRecord>;
  update(id: string, input: UpdateEncounter): Promise<EncounterRecord | null>;
  delete(id: string): Promise<boolean>;
  listByCapture(captureId: string): Promise<EncounterWithTerm[]>;
}

export class DrizzleEncounterRepository implements EncounterRepository {
  constructor(private readonly db: Database) {}
  async create(input: NewEncounter): Promise<EncounterRecord> {
    const [record] = await this.db.insert(encounters).values(input).returning();
    if (!record) throw new Error("Encounter insert did not return the created record.");
    return record;
  }
  async update(id: string, input: UpdateEncounter): Promise<EncounterRecord | null> {
    const [record] = await this.db.update(encounters).set({ ...input, updatedAt: new Date() }).where(eq(encounters.id, id)).returning();
    return record ?? null;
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
    } }).from(encounters).innerJoin(terms, eq(encounters.termId, terms.id)).where(eq(encounters.captureId, captureId));
    return rows.map(({ encounter, term }) => ({ ...encounter, term }));
  }
}

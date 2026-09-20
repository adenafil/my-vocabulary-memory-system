import { desc, eq, ilike, or } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, encounters, terms } from "../../db/schema";
import { normalizeTerm } from "../../db/schema";

export type SearchHit = {
  encounter: typeof encounters.$inferSelect;
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech">;
  capture: Pick<
    typeof captures.$inferSelect,
    | "id" | "status" | "kind" | "textContent" | "thumbnailObjectKey" | "contextText" | "translation"
    | "personalNote" | "sourceTitle" | "encounteredAt" | "uploadedAt"
  >;
};

export interface SearchRepository {
  search(query: string, limit: number): Promise<SearchHit[]>;
}

export class DrizzleSearchRepository implements SearchRepository {
  constructor(private readonly db: Database) {}

  async search(query: string, limit: number): Promise<SearchHit[]> {
    const normalized = normalizeTerm(query);
    const termPattern = `%${escapeLikePattern(normalized)}%`;
    const rawPattern = `%${escapeLikePattern(query.trim())}%`;
    const rows = await this.db
      .select({
        encounter: encounters,
        term: {
          id: terms.id,
          canonicalForm: terms.canonicalForm,
          normalizedForm: terms.normalizedForm,
          partOfSpeech: terms.partOfSpeech,
        },
        capture: {
          id: captures.id,
          status: captures.status,
          kind: captures.kind,
          textContent: captures.textContent,
          thumbnailObjectKey: captures.thumbnailObjectKey,
          contextText: captures.contextText,
          translation: captures.translation,
          personalNote: captures.personalNote,
          sourceTitle: captures.sourceTitle,
          encounteredAt: captures.encounteredAt,
          uploadedAt: captures.uploadedAt,
        },
      })
      .from(encounters)
      .innerJoin(terms, eq(encounters.termId, terms.id))
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .where(
        or(
          ilike(terms.canonicalForm, termPattern),
          ilike(terms.normalizedForm, termPattern),
          ilike(encounters.surfaceForm, rawPattern),
          ilike(encounters.meaningInContext, rawPattern),
          ilike(encounters.note, rawPattern),
          ilike(captures.textContent, rawPattern),
          ilike(captures.contextText, rawPattern),
          ilike(captures.translation, rawPattern),
          ilike(captures.personalNote, rawPattern),
        ),
      )
      .orderBy(desc(encounters.createdAt), desc(encounters.id))
      .limit(limit);
    return rows;
  }
}

function escapeLikePattern(query: string): string {
  return query.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

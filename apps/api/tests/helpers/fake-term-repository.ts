import type { TermReviewRecord } from "../../src/db/schema";
import type { EncounterRecord } from "../../src/modules/encounters/encounter.repository";
import type { NewTerm, TermMergeResult, TermRecord, TermRepository } from "../../src/modules/terms/term.repository";

export class FakeTermRepository implements TermRepository {
  terms = new Map<string, TermRecord>();
  linkedEncounters?: { encounters: Map<string, EncounterRecord> };
  linkedReviews?: TermReviewRecord[];
  async create(input: NewTerm) { const record = { ...input, partOfSpeech: input.partOfSpeech ?? "", generalNote: input.generalNote ?? null, createdAt: new Date(), updatedAt: new Date() } as TermRecord; this.terms.set(record.id, record); return record; }
  async findById(id: string) { return this.terms.get(id) ?? null; }
  async findByNormalizedFormAndPos(form: string, partOfSpeech: string) { return [...this.terms.values()].find(term => term.normalizedForm === form && term.partOfSpeech === partOfSpeech) ?? null; }
  async update(id: string, input: Partial<TermRecord>) { const current = this.terms.get(id); if (!current) return null; const updated = { ...current, ...input, updatedAt: new Date() }; this.terms.set(id, updated); return updated; }
  async delete(id: string) { return this.terms.delete(id); }
  async merge(sourceId: string, targetId: string, generalNote: string | null): Promise<TermMergeResult | null> {
    const source = this.terms.get(sourceId);
    const target = this.terms.get(targetId);
    if (!source || !target) return null;
    let movedEncounters = 0;
    if (this.linkedEncounters) {
      for (const encounter of this.linkedEncounters.encounters.values()) {
        if (encounter.termId === sourceId) { encounter.termId = targetId; encounter.updatedAt = new Date(); movedEncounters += 1; }
      }
    }
    let movedReviews = 0;
    if (this.linkedReviews) {
      for (const review of this.linkedReviews) {
        if (review.termId === sourceId) { review.termId = targetId; movedReviews += 1; }
      }
    }
    const updated = { ...target, generalNote, updatedAt: new Date() };
    this.terms.set(targetId, updated);
    this.terms.delete(sourceId);
    return { term: updated, movedEncounters, movedReviews };
  }
  async search(query: string, limit: number) { return [...this.terms.values()].filter(term => term.normalizedForm.includes(query)).slice(0, limit); }
}

import type { TermReviewRecord } from "../../src/db/schema";
import type { EncounterRecord, EncounterRepository, EncounterSortOrder, EncounterWithCapture, EncounterWithTerm, NewEncounter, UpdateEncounter } from "../../src/modules/encounters/encounter.repository";
import type { FakeCaptureRepository } from "./fake-capture-repository";
import type { FakeTermRepository } from "./fake-term-repository";

export class FakeEncounterRepository implements EncounterRepository {
  encounters = new Map<string, EncounterRecord>();
  reviewStore?: TermReviewRecord[];
  private sequence = 0;
  private order = new Map<string, number>();
  constructor(private terms: FakeTermRepository, private captures: FakeCaptureRepository) {
    captures.onThreadItemDeleted((itemId) => {
      for (const [id, encounter] of this.encounters) {
        if (encounter.threadItemId === itemId) this.encounters.set(id, { ...encounter, threadItemId: null });
      }
    });
  }
  async create(input: NewEncounter) { const record = { ...input, threadItemId: input.threadItemId ?? null, surfaceForm: input.surfaceForm ?? null, meaningInContext: input.meaningInContext ?? null, recognition: input.recognition ?? null, note: input.note ?? null, createdAt: new Date(), updatedAt: new Date() } as EncounterRecord; this.encounters.set(record.id, record); this.order.set(record.id, this.sequence++); return record; }
  async findById(id: string) { return this.encounters.get(id) ?? null; }
  async update(id: string, input: UpdateEncounter) { const current = this.encounters.get(id); if (!current) return null; const updated = { ...current, ...input, updatedAt: new Date() }; this.encounters.set(id, updated); return updated; }
  async reassign(id: string, input: UpdateEncounter & { termId: string }) {
    const current = this.encounters.get(id);
    if (!current) return null;
    const updated = { ...current, ...input, updatedAt: new Date() };
    this.encounters.set(id, updated);
    if (this.reviewStore) {
      for (const review of this.reviewStore) {
        if (review.encounterId === id) review.termId = input.termId;
      }
    }
    return updated;
  }
  async delete(id: string) { return this.encounters.delete(id); }
  async listByCapture(captureId: string): Promise<EncounterWithTerm[]> { return [...this.encounters.values()].filter(e => e.captureId === captureId).map(e => { const term = this.terms.terms.get(e.termId)!; return { ...e, term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech, generalNote: term.generalNote } }; }); }
  async listByCaptures(captureIds: string[]): Promise<Array<EncounterWithTerm & { captureId: string }>> { return [...this.encounters.values()].filter(e => captureIds.includes(e.captureId)).map(e => { const term = this.terms.terms.get(e.termId)!; return { ...e, captureId: e.captureId, term: { id: term.id, canonicalForm: term.canonicalForm, normalizedForm: term.normalizedForm, partOfSpeech: term.partOfSpeech, generalNote: term.generalNote } }; }); }
  async listByTerm(termId: string, order: EncounterSortOrder = "asc"): Promise<EncounterWithCapture[]> {
    const rows = [...this.encounters.values()].filter(e => e.termId === termId).map(e => {
      const capture = this.captures.captures.get(e.captureId)!;
      const threadItem = e.threadItemId
        ? (this.captures.threadItems.get(e.captureId) ?? []).find(item => item.id === e.threadItemId) ?? null
        : null;
      return { ...e, threadItem: threadItem ? { id: threadItem.id, position: threadItem.position, text: threadItem.text } : null, capture: { id: capture.id, status: capture.status, kind: capture.kind, textContent: capture.textContent, objectKey: capture.objectKey, contextText: capture.contextText, translation: capture.translation, personalNote: capture.personalNote, sourceType: capture.sourceType, sourceTitle: capture.sourceTitle, sourceDetail: capture.sourceDetail, sourceUrl: capture.sourceUrl, subtitleStartMs: capture.subtitleStartMs ?? null, subtitleEndMs: capture.subtitleEndMs ?? null, encounteredAt: capture.encounteredAt, uploadedAt: capture.uploadedAt, curatedAt: capture.curatedAt } };
    });
    rows.sort((a, b) => order === "desc" ? b.createdAt.getTime() - a.createdAt.getTime() || (this.order.get(b.id) ?? 0) - (this.order.get(a.id) ?? 0) : a.createdAt.getTime() - b.createdAt.getTime() || (this.order.get(a.id) ?? 0) - (this.order.get(b.id) ?? 0));
    return rows;
  }
  async listOtherMeanings(termId: string, excludeEncounterId: string, limit: number): Promise<Array<{ meaningInContext: string | null }>> {
    const seen = new Set<string>();
    const meanings: Array<{ meaningInContext: string | null }> = [];
    for (const encounter of this.encounters.values()) {
      if (encounter.termId !== termId || encounter.id === excludeEncounterId) continue;
      const meaning = encounter.meaningInContext?.trim();
      if (!meaning || seen.has(meaning)) continue;
      seen.add(meaning);
      meanings.push({ meaningInContext: encounter.meaningInContext });
      if (meanings.length >= limit) break;
    }
    return meanings.sort((left, right) => (left.meaningInContext ?? "").localeCompare(right.meaningInContext ?? ""));
  }
}

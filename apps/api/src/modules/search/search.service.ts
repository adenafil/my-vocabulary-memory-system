import type { SearchRepository } from "./search.repository";

export class SearchService {
  constructor(private readonly repository: SearchRepository) {}

  async search(query: string, limit: number) {
    const hits = await this.repository.search(query, limit);
    return {
      encounters: hits.map(({ encounter, term, capture, threadItem }) => ({
        id: encounter.id,
        surfaceForm: encounter.surfaceForm,
        meaningInContext: encounter.meaningInContext,
        recognition: encounter.recognition,
        note: encounter.note,
        createdAt: encounter.createdAt,
        threadItem,
        term,
        capture: {
          id: capture.id,
          status: capture.status,
          kind: capture.kind,
          textContent: capture.textContent,
          contextText: capture.contextText,
          translation: capture.translation,
          personalNote: capture.personalNote,
          sourceTitle: capture.sourceTitle,
          encounteredAt: capture.encounteredAt,
          uploadedAt: capture.uploadedAt,
        },
      })),
    };
  }
}

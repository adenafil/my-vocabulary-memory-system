import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { SearchRepository } from "./search.repository";

export class SearchService {
  constructor(
    private readonly repository: SearchRepository,
    private readonly storage: ObjectStorage,
    private readonly temporaryUrlTtlSeconds: number,
  ) {}

  async search(query: string, limit: number) {
    const hits = await this.repository.search(query, limit);
    return {
      encounters: await Promise.all(hits.map(async ({ encounter, term, capture }) => ({
        id: encounter.id,
        surfaceForm: encounter.surfaceForm,
        meaningInContext: encounter.meaningInContext,
        recognition: encounter.recognition,
        note: encounter.note,
        createdAt: encounter.createdAt,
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
          thumbnailUrl: capture.thumbnailObjectKey
            ? await this.storage.createTemporaryReadUrl(capture.thumbnailObjectKey, this.temporaryUrlTtlSeconds)
            : null,
        },
      }))),
    };
  }
}

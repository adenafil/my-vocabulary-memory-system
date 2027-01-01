import { resolveEncounterFrameId } from "../captures/capture-frames";
import type { CaptureRepository } from "../captures/capture.repository";
import type { SearchRepository } from "./search.repository";

export class SearchService {
  constructor(
    private readonly repository: SearchRepository,
    private readonly captures: Pick<CaptureRepository, "listFramesByCaptureIds">,
  ) {}

  async search(query: string, limit: number) {
    const hits = await this.repository.search(query, limit);
    const captureIds = [...new Set(hits.map((hit) => hit.capture.id))];
    const framesByCapture = captureIds.length > 0
      ? await this.captures.listFramesByCaptureIds(captureIds)
      : new Map();
    return {
      encounters: hits.map(({ encounter, term, capture, threadItem }) => ({
        id: encounter.id,
        surfaceForm: encounter.surfaceForm,
        meaningInContext: encounter.meaningInContext,
        recognition: encounter.recognition,
        note: encounter.note,
        createdAt: encounter.createdAt,
        frameId: resolveEncounterFrameId({
          frames: framesByCapture.get(capture.id) ?? [],
          captureMediaId: encounter.captureMediaId,
          forms: [encounter.surfaceForm, term.canonicalForm],
          contextTexts: [threadItem?.text, capture.contextText],
        }),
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

import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { EncounterRepository } from "../encounters/encounter.repository";
import type { TermRepository } from "../terms/term.repository";
import type { ReviewRepository } from "./review.repository";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export class ReviewService {
  constructor(
    private readonly repository: ReviewRepository,
    private readonly terms: TermRepository,
    private readonly encounters: EncounterRepository,
    private readonly storage: ObjectStorage,
    private readonly temporaryUrlTtlSeconds: number,
  ) {}

  async create(termId: string, input: { encounterId?: string | null | undefined; recognition: Recognition; note?: string | null | undefined }) {
    if (!await this.terms.findById(termId)) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    if (input.encounterId) {
      const owned = await this.encounters.listByTerm(termId);
      if (!owned.some((encounter) => encounter.id === input.encounterId)) {
        throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found for this term.", 404);
      }
    }
    return this.repository.create({
      id: crypto.randomUUID(),
      termId,
      encounterId: input.encounterId ?? null,
      recognition: input.recognition,
      note: input.note ?? null,
    });
  }

  async listByTerm(termId: string) {
    if (!await this.terms.findById(termId)) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return this.repository.listByTerm(termId);
  }

  async next(recognitions?: Recognition[]) {
    const candidate = await this.repository.randomCandidate(recognitions);
    if (!candidate) return null;
    return {
      term: candidate.term,
      encounter: {
        id: candidate.encounter.id,
        surfaceForm: candidate.encounter.surfaceForm,
        meaningInContext: candidate.encounter.meaningInContext,
        recognition: candidate.encounter.recognition,
        note: candidate.encounter.note,
        createdAt: candidate.encounter.createdAt,
        capture: {
          id: candidate.capture.id,
          status: candidate.capture.status,
          kind: candidate.capture.kind,
          textContent: candidate.capture.textContent,
          contextText: candidate.capture.contextText,
          sourceType: candidate.capture.sourceType,
          sourceTitle: candidate.capture.sourceTitle,
          sourceDetail: candidate.capture.sourceDetail,
          uploadedAt: candidate.capture.uploadedAt,
          thumbnailUrl: candidate.capture.thumbnailObjectKey
            ? await this.storage.createTemporaryReadUrl(candidate.capture.thumbnailObjectKey, this.temporaryUrlTtlSeconds)
            : null,
          imageUrl: candidate.capture.objectKey
            ? await this.storage.createTemporaryReadUrl(candidate.capture.objectKey, this.temporaryUrlTtlSeconds)
            : null,
        },
      },
    };
  }
}

import { AppError } from "../../http/errors";
import { normalizePartOfSpeech, normalizeTerm } from "../../db/schema";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { presignPublicFrames, resolveEncounterFrameId, type PublicCaptureFrame } from "../captures/capture-frames";
import type { CaptureRepository } from "../captures/capture.repository";
import type { EncounterRepository, EncounterSortOrder } from "../encounters/encounter.repository";
import type { TermRepository } from "./term.repository";

export type TermDetailDependencies = {
  encounters: EncounterRepository;
  captures: CaptureRepository;
  storage: ObjectStorage;
  temporaryUrlTtlSeconds: number;
};

export class TermService {
  constructor(
    private readonly repository: TermRepository,
    private readonly detail?: TermDetailDependencies,
  ) {}

  async create(input: { canonicalForm: string; partOfSpeech?: string | null | undefined; generalNote?: string | null | undefined }) {
    const normalizedForm = normalizeTerm(input.canonicalForm);
    const partOfSpeech = normalizePartOfSpeech(input.partOfSpeech);
    if (await this.repository.findByNormalizedFormAndPos(normalizedForm, partOfSpeech)) {
      throw new AppError("TERM_ALREADY_EXISTS", "A term with this form and part of speech already exists.", 409);
    }
    return this.repository.create({
      id: crypto.randomUUID(),
      canonicalForm: input.canonicalForm.trim(),
      normalizedForm,
      partOfSpeech,
      generalNote: input.generalNote ?? null,
    });
  }

  async getById(id: string) {
    const term = await this.repository.findById(id);
    if (!term) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return term;
  }

  async update(id: string, input: { canonicalForm?: string | undefined; partOfSpeech?: string | null | undefined; generalNote?: string | null | undefined }) {
    const current = await this.getById(id);
    const canonicalForm = input.canonicalForm !== undefined ? input.canonicalForm.trim() : current.canonicalForm;
    const normalizedForm = normalizeTerm(canonicalForm);
    const partOfSpeech = input.partOfSpeech !== undefined ? normalizePartOfSpeech(input.partOfSpeech) : current.partOfSpeech;
    const clash = await this.repository.findByNormalizedFormAndPos(normalizedForm, partOfSpeech);
    if (clash && clash.id !== id) {
      throw new AppError("TERM_ALREADY_EXISTS", "Another term with this form and part of speech already exists.", 409);
    }
    const updated = await this.repository.update(id, {
      canonicalForm,
      normalizedForm,
      partOfSpeech,
      ...(input.generalNote !== undefined ? { generalNote: input.generalNote } : {}),
    });
    if (!updated) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return updated;
  }

  async merge(sourceId: string, input: { targetTermId: string; generalNote?: string | null | undefined }) {
    if (sourceId === input.targetTermId) {
      throw new AppError("CANNOT_MERGE_INTO_SELF", "A term cannot be merged into itself.", 400);
    }
    const source = await this.getById(sourceId);
    const target = await this.getById(input.targetTermId);
    const targetNote = target.generalNote?.trim() ? target.generalNote : null;
    const sourceNote = source.generalNote?.trim() ? source.generalNote : null;
    const generalNote = input.generalNote !== undefined ? input.generalNote : (targetNote ?? sourceNote);
    const result = await this.repository.merge(source.id, target.id, generalNote);
    if (!result) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return result;
  }

  async getDetail(id: string, order: EncounterSortOrder = "asc") {
    if (!this.detail) throw new AppError("TERM_TIMELINE_UNAVAILABLE", "Term timelines are not available.", 500);
    const detail = this.detail;
    const term = await this.getById(id);
    const encounters = await detail.encounters.listByTerm(id, order);
    const chronological = order === "asc" ? encounters : [...encounters].reverse();
    const rated = chronological.filter((encounter) => encounter.recognition !== null);

    // One presigned URL per Capture and one bulk frame query keep a long
    // timeline from repeating work for every encounter of the same moment.
    const capturesById = new Map(encounters.map((encounter) => [encounter.capture.id, encounter.capture]));
    const frameRows = await detail.captures.listFramesByCaptureIds([...capturesById.keys()]);
    const views = new Map<string, { imageUrl: string | null; frames: PublicCaptureFrame[] }>();
    await Promise.all([...capturesById].map(async ([captureId, capture]) => {
      const imageUrl = capture.objectKey
        ? await detail.storage.createTemporaryReadUrl(capture.objectKey, detail.temporaryUrlTtlSeconds)
        : null;
      const rows = frameRows.get(captureId) ?? [];
      const frames = rows.length > 0 && capture.kind === "image"
        ? await presignPublicFrames({
          frames: rows,
          primaryImageUrl: imageUrl,
          storage: detail.storage,
          temporaryUrlTtlSeconds: detail.temporaryUrlTtlSeconds,
        })
        : [];
      views.set(captureId, { imageUrl, frames });
    }));

    const timeline = encounters.map((encounter) => {
      const view = views.get(encounter.capture.id)!;
      return {
        id: encounter.id,
        surfaceForm: encounter.surfaceForm,
        meaningInContext: encounter.meaningInContext,
        recognition: encounter.recognition,
        note: encounter.note,
        createdAt: encounter.createdAt,
        updatedAt: encounter.updatedAt,
        frameId: resolveEncounterFrameId({
          frames: view.frames,
          captureMediaId: encounter.captureMediaId,
          forms: [encounter.surfaceForm, term.canonicalForm],
          contextTexts: [encounter.threadItem?.text, encounter.capture.contextText],
        }),
        threadItem: encounter.threadItem,
        capture: {
          id: encounter.capture.id,
          status: encounter.capture.status,
          kind: encounter.capture.kind,
          textContent: encounter.capture.textContent,
          contextText: encounter.capture.contextText,
          translation: encounter.capture.translation,
          personalNote: encounter.capture.personalNote,
          sourceType: encounter.capture.sourceType,
          sourceTitle: encounter.capture.sourceTitle,
          sourceDetail: encounter.capture.sourceDetail,
          sourceUrl: encounter.capture.sourceUrl,
          subtitleStartMs: encounter.capture.subtitleStartMs,
          subtitleEndMs: encounter.capture.subtitleEndMs,
          encounteredAt: encounter.capture.encounteredAt,
          uploadedAt: encounter.capture.uploadedAt,
          curatedAt: encounter.capture.curatedAt,
          imageUrl: view.imageUrl,
        },
      };
    });

    return {
      term,
      encounterCount: encounters.length,
      firstSeen: chronological[0]?.createdAt ?? null,
      lastSeen: chronological.at(-1)?.createdAt ?? null,
      recognitionSequence: rated.map((encounter) => encounter.recognition),
      framesByCapture: Object.fromEntries(
        [...views]
          .filter(([, view]) => view.frames.length > 0)
          .map(([captureId, view]) => [captureId, view.frames]),
      ),
      encounters: timeline,
    };
  }

  search(query: string, limit: number) {
    return this.repository.search(normalizeTerm(query), limit);
  }
}

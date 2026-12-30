import { AppError } from "../../http/errors";
import { normalizePartOfSpeech, normalizeTerm } from "../../db/schema";
import type { CaptureRepository } from "../captures/capture.repository";
import type { TermRepository } from "../terms/term.repository";
import type { EncounterRepository, ImportEncounterItem, UpdateEncounter } from "./encounter.repository";
import type { ImportEncountersInput } from "./encounter.schemas";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export class EncounterService {
  constructor(
    private readonly repository: EncounterRepository,
    private readonly captures: CaptureRepository,
    private readonly terms: TermRepository,
  ) {}

  async create(captureId: string, input: { termId: string; captureMediaId?: string | null | undefined; threadItemId?: string | null | undefined; surfaceForm?: string | null | undefined; meaningInContext?: string | null | undefined; recognition?: Recognition | null | undefined; note?: string | null | undefined }) {
    const capture = await this.captures.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (!await this.terms.findById(input.termId)) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    if (input.captureMediaId) {
      const frame = await this.captures.findFrame(captureId, input.captureMediaId);
      if (!frame) throw new AppError("CAPTURE_FRAME_NOT_FOUND", "Frame was not found on this capture.", 404);
    }
    if (input.threadItemId) {
      const paragraph = await this.captures.findThreadItem(captureId, input.threadItemId);
      if (!paragraph) throw new AppError("THREAD_ITEM_NOT_FOUND", "Paragraph was not found on this capture.", 404);
    }
    const encounter = await this.repository.create({
      id: crypto.randomUUID(), captureId, termId: input.termId,
      captureMediaId: input.captureMediaId ?? null,
      threadItemId: input.threadItemId ?? null,
      surfaceForm: input.surfaceForm ?? null,
      meaningInContext: input.meaningInContext ?? null,
      recognition: input.recognition ?? "unknown",
      note: input.note ?? null,
    });
    if (capture.status === "inbox") await this.captures.update(captureId, { status: "in_progress" });
    return encounter;
  }
  async importBatch(captureId: string, input: ImportEncountersInput) {
    const capture = await this.captures.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (input.captureMediaId) {
      const frame = await this.captures.findFrame(captureId, input.captureMediaId);
      if (!frame) throw new AppError("CAPTURE_FRAME_NOT_FOUND", "Frame was not found on this capture.", 404);
    }
    if (input.threadItemId) {
      const paragraph = await this.captures.findThreadItem(captureId, input.threadItemId);
      if (!paragraph) throw new AppError("THREAD_ITEM_NOT_FOUND", "Paragraph was not found on this capture.", 404);
    }

    const items: ImportEncounterItem[] = [];
    for (const item of input.items) {
      if (item.termId && !await this.terms.findById(item.termId)) {
        throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
      }
      const canonicalForm = item.canonicalForm.trim();
      items.push({
        termId: item.termId ?? null,
        canonicalForm,
        normalizedForm: normalizeTerm(canonicalForm),
        partOfSpeech: normalizePartOfSpeech(item.partOfSpeech),
        surfaceForm: item.surfaceForm?.trim() || null,
        meaningInContext: item.meaningInContext?.trim() || null,
        recognition: item.recognition ?? "unknown",
        note: item.note?.trim() || null,
      });
    }

    const result = await this.repository.importBatch({
      captureId,
      captureMediaId: input.captureMediaId ?? null,
      threadItemId: input.threadItemId ?? null,
      translation: input.translation?.trim() || null,
      items,
    });
    if (capture.status === "inbox" && (result.createdEncounters > 0 || result.translationSaved)) {
      await this.captures.update(captureId, { status: "in_progress" });
    }
    return result;
  }
  async update(id: string, input: UpdateEncounter & { recognition?: Recognition | null }) {
    const normalized: UpdateEncounter = input.recognition === null
      ? { ...input, recognition: "unknown" }
      : input;
    if (input.termId === undefined) {
      const encounter = await this.repository.update(id, normalized);
      if (!encounter) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
      return encounter;
    }
    const current = await this.repository.findById(id);
    if (!current) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
    if (!await this.terms.findById(input.termId)) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    const reassigned = await this.repository.reassign(id, { ...normalized, termId: input.termId });
    if (!reassigned) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
    return reassigned;
  }
  async delete(id: string) {
    if (!await this.repository.delete(id)) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
  }
  listByCapture(captureId: string) { return this.repository.listByCapture(captureId); }
}

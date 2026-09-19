import { AppError } from "../../http/errors";
import type { CaptureRepository } from "../captures/capture.repository";
import type { TermRepository } from "../terms/term.repository";
import type { EncounterRepository, UpdateEncounter } from "./encounter.repository";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export class EncounterService {
  constructor(
    private readonly repository: EncounterRepository,
    private readonly captures: CaptureRepository,
    private readonly terms: TermRepository,
  ) {}

  async create(captureId: string, input: { termId: string; surfaceForm?: string | null | undefined; meaningInContext?: string | null | undefined; recognition?: Recognition | null | undefined; note?: string | null | undefined }) {
    if (!await this.captures.findById(captureId)) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (!await this.terms.findById(input.termId)) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return this.repository.create({
      id: crypto.randomUUID(), captureId, termId: input.termId,
      surfaceForm: input.surfaceForm ?? null,
      meaningInContext: input.meaningInContext ?? null,
      recognition: input.recognition ?? null,
      note: input.note ?? null,
    });
  }
  async update(id: string, input: UpdateEncounter) {
    const encounter = await this.repository.update(id, input);
    if (!encounter) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
    return encounter;
  }
  async delete(id: string) {
    if (!await this.repository.delete(id)) throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
  }
  listByCapture(captureId: string) { return this.repository.listByCapture(captureId); }
}

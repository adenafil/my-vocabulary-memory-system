import { AppError } from "../../http/errors";
import { normalizeTerm } from "../../db/schema";
import type { TermRepository } from "./term.repository";

export class TermService {
  constructor(private readonly repository: TermRepository) {}

  async create(input: { canonicalForm: string; partOfSpeech?: string | null | undefined; generalNote?: string | null | undefined }) {
    const normalizedForm = normalizeTerm(input.canonicalForm);
    if (await this.repository.findByNormalizedForm(normalizedForm)) {
      throw new AppError("TERM_ALREADY_EXISTS", "A term with this normalized form already exists.", 409);
    }
    return this.repository.create({
      id: crypto.randomUUID(),
      canonicalForm: input.canonicalForm.trim(),
      normalizedForm,
      partOfSpeech: input.partOfSpeech ?? null,
      generalNote: input.generalNote ?? null,
    });
  }

  async getById(id: string) {
    const term = await this.repository.findById(id);
    if (!term) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return term;
  }

  search(query: string, limit: number) {
    return this.repository.search(normalizeTerm(query), limit);
  }
}

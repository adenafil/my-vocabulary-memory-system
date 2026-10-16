import { AppError } from "../../http/errors";
import type { recognitionValues } from "../../db/schema";
import type { StatsRepository, TermAggregate, TermEncounterExcerpt } from "./stats.repository";
import { decodeTermCursor, encodeTermCursor } from "./term-cursor";

type Recognition = (typeof recognitionValues)[number];

export type TermSort = "frequent" | "recent" | "alpha" | "random";

export type TermEncounterPreview = Pick<TermEncounterExcerpt, "meaningInContext" | "note">;

export type TermStat = TermAggregate & { recognitionSequence: Recognition[]; latestEncounter: TermEncounterPreview | null };

export type ActivityDay = {
  date: string;
  captures: number;
  curated: number;
  terms: number;
  encounters: number;
  reviews: number;
};

export type ActivitySummary = {
  days: number;
  startDate: string;
  endDate: string;
  totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number };
  buckets: ActivityDay[];
};

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isLearnedJourney(sequence: readonly Recognition[]): boolean {
  return sequence.length > 0 && sequence[0] === "unknown" && sequence.at(-1) === "known";
}

export function isForgottenJourney(sequence: readonly Recognition[]): boolean {
  return sequence.length > 0 && sequence.includes("known") && sequence.at(-1) !== "known";
}

export class StatsService {
  constructor(private readonly repository: StatsRepository) {}

  private async sequences(): Promise<Map<string, Recognition[]>> {
    const rated = await this.repository.ratedEncounters();
    const sequences = new Map<string, Recognition[]>();
    for (const row of rated) {
      const sequence = sequences.get(row.termId) ?? [];
      sequence.push(row.recognition);
      sequences.set(row.termId, sequence);
    }
    return sequences;
  }

  async overview() {
    const [byStatus, termTotal, encounterTotal, aggregates, distinctSources] = await Promise.all([
      this.repository.countCapturesByStatus(),
      this.repository.countTerms(),
      this.repository.countEncounters(),
      this.repository.termAggregates(),
      this.repository.countDistinctSources(),
    ]);
    const sequences = await this.sequences();
    const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
    const mostFrequent = [...aggregates]
      .filter((row) => row.encounterCount > 0)
      .sort((a, b) => b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm) || a.termId.localeCompare(b.termId))
      .slice(0, 10);
    const learned = aggregates.filter((row) => isLearnedJourney(sequences.get(row.termId) ?? []));
    const forgotten = aggregates.filter((row) => isForgottenJourney(sequences.get(row.termId) ?? []));
    return {
      captures: { total, byStatus },
      terms: { total: termTotal },
      encounters: { total: encounterTotal },
      repeatedTerms: {
        twice: aggregates.filter((row) => row.encounterCount === 2).length,
        thriceOrMore: aggregates.filter((row) => row.encounterCount >= 3).length,
      },
      mostFrequent: mostFrequent.map((row) => ({
        term: { id: row.termId, canonicalForm: row.canonicalForm, normalizedForm: row.normalizedForm, partOfSpeech: row.partOfSpeech },
        encounterCount: row.encounterCount,
        firstSeen: row.firstSeen,
        lastSeen: row.lastSeen,
      })),
      learned: learned.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
      forgotten: forgotten.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
      distinctSources,
    };
  }

  async terms(input: { sort: TermSort; limit: number; seed?: string; cursor?: string }): Promise<{ terms: TermStat[]; total: number; nextCursor: string | null }> {
    const sort = input.sort;
    const trimmedSeed = input.seed?.trim() ? input.seed.trim() : undefined;
    if (sort === "random" && !trimmedSeed) {
      throw new AppError("SORT_SEED_REQUIRED", "A seed is required for random order.", 400);
    }
    const decoded = input.cursor ? decodeTermCursor(input.cursor) : undefined;
    if (decoded) {
      if (decoded.sort !== sort) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: "cursor", message: "Cursor does not match the requested sort order." },
        ]);
      }
      if (sort === "random" && (decoded.seed ?? undefined) !== trimmedSeed) {
        throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
          { path: "cursor", message: "Cursor does not match the requested seed." },
        ]);
      }
    }

    const stale = () => {
      throw new AppError("TERM_LIST_CHANGED", "The terms list changed while paging. Start over from the first page.", 409);
    };

    const cursorKeys = decoded
      ? {
          termId: decoded.termId,
          ...(decoded.encounterCount !== undefined ? { encounterCount: decoded.encounterCount } : {}),
          ...(decoded.lastSeen !== undefined ? { lastSeen: decoded.lastSeen } : {}),
          ...(decoded.canonicalForm !== undefined ? { canonicalForm: decoded.canonicalForm } : {}),
          ...(decoded.partOfSpeech !== undefined ? { partOfSpeech: decoded.partOfSpeech } : {}),
          ...(decoded.randomKey !== undefined ? { randomKey: decoded.randomKey } : {}),
        }
      : undefined;

    const buildNextCursor = (last: { termId: string; encounterCount: number; lastSeen: Date | null; canonicalForm: string; partOfSpeech: string; randomKey?: string | null }, revision: number): string | null => {
      if (sort === "frequent") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, encounterCount: last.encounterCount, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (sort === "recent") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, lastSeen: last.lastSeen, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (sort === "alpha") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, canonicalForm: last.canonicalForm, partOfSpeech: last.partOfSpeech });
      }
      if (typeof last.randomKey === "string") {
        return encodeTermCursor({ sort, ...(trimmedSeed ? { seed: trimmedSeed } : {}), termId: last.termId, revision, randomKey: last.randomKey });
      }
      return null;
    };

    const readPage = async (revision: number) => {
      const rows = await this.repository.listTermPage({
        sort,
        ...(trimmedSeed ? { seed: trimmedSeed } : {}),
        limit: input.limit + 1,
        ...(cursorKeys ? { cursor: cursorKeys } : {}),
      });
      const hasNextPage = rows.length > input.limit;
      const page = rows.slice(0, input.limit);
      const termIds = page.map((row) => row.termId);
      const [sequences, excerpts] = await Promise.all([
        this.sequencesForTerms(termIds),
        this.latestExcerptsForTerms(termIds),
      ]);
      const terms = page.map((row) => {
        const { randomKey: _randomKey, ...aggregate } = row;
        const excerpt = excerpts.get(row.termId);
        return {
          ...aggregate,
          recognitionSequence: sequences.get(row.termId) ?? [],
          latestEncounter: excerpt ? { meaningInContext: excerpt.meaningInContext, note: excerpt.note } : null,
        };
      });
      const last = page.at(-1);
      const nextCursor = hasNextPage && last ? buildNextCursor(last, revision) : null;
      return { terms, nextCursor };
    };

    if (!decoded) {
      // Return a first page only when its count, rows, and recognition sequences
      // were read while the collection revision remained unchanged.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const revisionBefore = await this.repository.getTermListRevision();
        const total = await this.repository.countTerms();
        const result = total === 0
          ? { terms: [], nextCursor: null }
          : await readPage(revisionBefore);
        const revisionAfter = await this.repository.getTermListRevision();
        if (revisionBefore === revisionAfter) return { ...result, total };
      }
      throw new AppError("TERM_LIST_BUSY", "The terms list is changing. Please retry the request.", 503);
    }

    const revisionBefore = await this.repository.getTermListRevision();
    if (decoded.revision !== revisionBefore) stale();
    const total = await this.repository.countTerms();
    const { terms, nextCursor } = await readPage(revisionBefore);
    const revisionAfter = await this.repository.getTermListRevision();
    if (revisionAfter !== revisionBefore) stale();
    return { terms, total, nextCursor };
  }

  private async sequencesForTerms(termIds: string[]): Promise<Map<string, Recognition[]>> {
    if (termIds.length === 0) return new Map();
    const forTerms = this.repository.ratedEncountersForTerms?.bind(this.repository);
    const rated = forTerms
      ? await forTerms(termIds)
      : (await this.repository.ratedEncounters()).filter((row) => termIds.includes(row.termId));
    const sequences = new Map<string, Recognition[]>();
    for (const row of rated) {
      const sequence = sequences.get(row.termId) ?? [];
      sequence.push(row.recognition);
      sequences.set(row.termId, sequence);
    }
    return sequences;
  }

  private async latestExcerptsForTerms(termIds: string[]): Promise<Map<string, TermEncounterExcerpt>> {
    if (termIds.length === 0) return new Map();
    const rows = await this.repository.latestEncountersForTerms(termIds);
    // Blank values (empty or whitespace-only) mean "nothing recorded": report
    // them as null so clients see one shape, and trim what previews. A row with
    // no surviving field carries no preview at all.
    const previews = new Map<string, TermEncounterExcerpt>();
    for (const row of rows) {
      const meaningInContext = row.meaningInContext?.trim() || null;
      const note = row.note?.trim() || null;
      if (meaningInContext === null && note === null) continue;
      previews.set(row.termId, { termId: row.termId, meaningInContext, note });
    }
    return previews;
  }

  async activity(days: 7 | 30 | 365, now = new Date()): Promise<ActivitySummary> {
    const today = startOfUtcDay(now);
    const start = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1_000);
    const endExclusive = new Date(today.getTime() + 24 * 60 * 60 * 1_000);
    const counts = await this.repository.activityCounts(start, endExclusive);
    const captures = new Map(counts.captures.map((row) => [row.day, row.count]));
    const curated = new Map(counts.curated.map((row) => [row.day, row.count]));
    const termCounts = new Map(counts.terms.map((row) => [row.day, row.count]));
    const encounterCounts = new Map(counts.encounters.map((row) => [row.day, row.count]));
    const reviewCounts = new Map(counts.reviews.map((row) => [row.day, row.count]));
    const buckets: ActivityDay[] = [];
    for (let index = 0; index < days; index += 1) {
      const date = new Date(start.getTime() + index * 24 * 60 * 60 * 1_000);
      const key = toUtcDateString(date);
      buckets.push({
        date: key,
        captures: captures.get(key) ?? 0,
        curated: curated.get(key) ?? 0,
        terms: termCounts.get(key) ?? 0,
        encounters: encounterCounts.get(key) ?? 0,
        reviews: reviewCounts.get(key) ?? 0,
      });
    }
    const totals = buckets.reduce(
      (sum, bucket) => ({
        captures: sum.captures + bucket.captures,
        curated: sum.curated + bucket.curated,
        terms: sum.terms + bucket.terms,
        encounters: sum.encounters + bucket.encounters,
        reviews: sum.reviews + bucket.reviews,
      }),
      { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
    );
    return { days, startDate: toUtcDateString(start), endDate: toUtcDateString(today), totals, buckets };
  }
}

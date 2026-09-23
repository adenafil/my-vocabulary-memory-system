import type { recognitionValues } from "../../db/schema";
import type { StatsRepository, TermAggregate } from "./stats.repository";

type Recognition = (typeof recognitionValues)[number];

export type TermSort = "frequent" | "recent" | "alpha" | "random";

export type TermStat = TermAggregate & { recognitionSequence: Recognition[] };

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

/** Deterministic per-row key so `?sort=random&seed=…` replays the same order. */
export function hashSeededOrder(seed: string, key: string): number {
  let hash = 2166136261;
  const input = `${seed}:${key}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash += hash << 13;
  hash ^= hash >>> 7;
  hash += hash << 3;
  hash ^= hash >>> 17;
  hash += hash << 5;
  return hash >>> 0;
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
      .sort((a, b) => b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm))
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

  async terms(sort: TermSort, limit: number, seed?: string): Promise<TermStat[]> {
    const [aggregates, sequences] = await Promise.all([
      this.repository.termAggregates(),
      this.sequences(),
    ]);
    if (sort === "random") {
      const trimmedSeed = seed?.trim();
      const shuffled = [...aggregates];
      if (trimmedSeed) {
        shuffled.sort((a, b) => hashSeededOrder(trimmedSeed, a.termId) - hashSeededOrder(trimmedSeed, b.termId) || a.canonicalForm.localeCompare(b.canonicalForm));
      } else {
        for (let index = shuffled.length - 1; index > 0; index -= 1) {
          const other = Math.floor(Math.random() * (index + 1));
          [shuffled[index], shuffled[other]] = [shuffled[other]!, shuffled[index]!];
        }
      }
      return shuffled.slice(0, limit).map((row) => ({ ...row, recognitionSequence: sequences.get(row.termId) ?? [] }));
    }
    const sorted = [...aggregates].sort((a, b) => {
      if (sort === "recent") return (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0) || a.canonicalForm.localeCompare(b.canonicalForm);
      if (sort === "alpha") return a.canonicalForm.localeCompare(b.canonicalForm);
      return b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm);
    });
    return sorted.slice(0, limit).map((row) => ({ ...row, recognitionSequence: sequences.get(row.termId) ?? [] }));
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

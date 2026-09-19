import type { recognitionValues } from "../../db/schema";
import type { StatsRepository, TermAggregate } from "./stats.repository";

type Recognition = (typeof recognitionValues)[number];

export type TermStat = TermAggregate & { recognitionSequence: Recognition[] };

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
        term: { id: row.termId, canonicalForm: row.canonicalForm, normalizedForm: row.normalizedForm },
        encounterCount: row.encounterCount,
        firstSeen: row.firstSeen,
        lastSeen: row.lastSeen,
      })),
      learned: learned.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
      forgotten: forgotten.map((row) => ({ term: { id: row.termId, canonicalForm: row.canonicalForm } })),
      distinctSources,
    };
  }

  async terms(sort: "frequent" | "recent" | "alpha", limit: number): Promise<TermStat[]> {
    const [aggregates, sequences] = await Promise.all([
      this.repository.termAggregates(),
      this.sequences(),
    ]);
    const sorted = [...aggregates].sort((a, b) => {
      if (sort === "recent") return (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0) || a.canonicalForm.localeCompare(b.canonicalForm);
      if (sort === "alpha") return a.canonicalForm.localeCompare(b.canonicalForm);
      return b.encounterCount - a.encounterCount || a.canonicalForm.localeCompare(b.canonicalForm);
    });
    return sorted.slice(0, limit).map((row) => ({ ...row, recognitionSequence: sequences.get(row.termId) ?? [] }));
  }
}

import { createHash } from "node:crypto";
import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { DAY_MS, startOfUtcDay } from "../../lib/utc-day";
import type { EncounterRepository } from "../encounters/encounter.repository";
import type { TermRepository } from "../terms/term.repository";
import type { NextReviewCandidate, ReviewRepository } from "./review.repository";
import type { recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export const REVIEW_COOLDOWN_HOURS = 72;
export const REVIEW_COOLDOWN_MS = REVIEW_COOLDOWN_HOURS * 60 * 60 * 1_000;

type ReviewUnavailableReason = "no_rated_encounters" | "no_matches" | "all_seen" | "all_recent";

export type ReviewProgress = {
  today: number;
  goal: number;
  eligible: number;
  neverReviewed: number;
  progressPercent: number;
  goalMet: boolean;
};

const emptyReview = (reason: ReviewUnavailableReason) => ({ candidate: null, reason });

export type NextReviewInput = {
  recognitions?: ReviewRecognitionFilter[] | undefined;
  excludedTermIds?: string[] | undefined;
  includeRecent?: boolean | undefined;
  seed?: string | undefined;
};

/** Filter value for encounters whose recognition was never rated. */
export type ReviewRecognitionFilter = Recognition | "not_assessed";

/** Deterministic shuffle key mirroring the Moments feed (`md5(seed || id)`). */
export function reviewSeedKey(seed: string, id: string): string {
  return createHash("md5").update(`${seed}${id}`, "utf8").digest("hex");
}

export class ReviewService {
  constructor(
    private readonly repository: ReviewRepository,
    private readonly terms: TermRepository,
    private readonly encounters: EncounterRepository,
    private readonly storage: ObjectStorage,
    private readonly temporaryUrlTtlSeconds: number,
    private readonly now: () => Date = () => new Date(),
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

  /** Today's count against the standing goal, plus a quick read on the waiting queue. */
  async progress(goal: number, now = this.now()): Promise<ReviewProgress> {
    const dayStart = startOfUtcDay(now);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const counts = await this.repository.progressCounts({
      dayStart,
      dayEnd,
      cutoff: new Date(now.getTime() - REVIEW_COOLDOWN_MS),
    });
    return {
      ...counts,
      goal,
      progressPercent: goal > 0 ? Math.min(100, Math.round((counts.today / goal) * 100)) : 0,
      goalMet: goal > 0 && counts.today >= goal,
    };
  }

  async next(input: NextReviewInput = {}) {
    const states = await this.repository.listReviewableTerms();
    if (states.length === 0) return emptyReview("no_rated_encounters");
    const recognitions = input.recognitions?.length ? new Set<ReviewRecognitionFilter>(input.recognitions) : null;
    const matching = states.filter(state => !recognitions
      || (state.recognition === null ? recognitions.has("not_assessed") : recognitions.has(state.recognition)));
    if (matching.length === 0) return emptyReview("no_matches");

    const excludedTermIds = new Set(input.excludedTermIds ?? []);
    const unseen = matching.filter(state => !excludedTermIds.has(state.termId));
    if (unseen.length === 0) return emptyReview("all_seen");

    const reviewedAfter = new Date(this.now().getTime() - REVIEW_COOLDOWN_MS);
    const eligible = input.includeRecent
      ? unseen
      : unseen.filter(state => !state.lastReviewedAt || state.lastReviewedAt.getTime() <= reviewedAfter.getTime());
    if (eligible.length === 0) return emptyReview("all_recent");

    const seed = input.seed?.trim() || undefined;
    const ordered = seed
      ? [...eligible].sort((left, right) => {
        const key = reviewSeedKey(seed, left.termId).localeCompare(reviewSeedKey(seed, right.termId));
        return key !== 0 ? key : left.termId.localeCompare(right.termId);
      })
      : [...eligible];
    const remaining = [...ordered];
    let candidate: NextReviewCandidate | null = null;
    while (!candidate && remaining.length > 0) {
      const selected = seed
        ? remaining.shift()!
        : remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]!;
      candidate = await this.repository.randomEncounter(selected.termId, selected.recognition, seed);
    }
    if (!candidate) return emptyReview("no_rated_encounters");

    return {
      candidate: {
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
      },
      reason: null,
    };
  }
}

import { createHash } from "node:crypto";
import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { DAY_MS, startOfAppDay } from "../../lib/app-day";
import { presignPublicFrames, resolveEncounterFrameId } from "../captures/capture-frames";
import type { CaptureRepository } from "../captures/capture.repository";
import type { EncounterRepository } from "../encounters/encounter.repository";
import type { TermRepository } from "../terms/term.repository";
import type { NextReviewCandidate, ReviewRepository } from "./review.repository";
import { DEFAULT_REVIEW_INTERVAL_DAYS, type recognitionValues } from "../../db/schema";

type Recognition = (typeof recognitionValues)[number];

export type ReviewQueue = "waiting" | "never" | "all";

export type ReviewUnavailableReason = "no_rated_encounters" | "no_matches" | "all_seen" | "all_recent" | "no_never_reviewed";

export type ReviewProgress = {
  today: number;
  goal: number;
  intervalDays: number;
  eligible: number;
  neverReviewed: number;
  progressPercent: number;
  goalMet: boolean;
};

const emptyReview = (reason: ReviewUnavailableReason) => ({ candidate: null, reason });

export type NextReviewInput = {
  recognitions?: ReviewRecognitionFilter[] | undefined;
  excludedTermIds?: string[] | undefined;
  queue?: ReviewQueue | undefined;
  seed?: string | undefined;
  captureSessionId?: string | undefined;
};

export type ReviewRecognitionFilter = Recognition;

/** Deterministic shuffle key mirroring the Moments feed (`md5(seed || id)`). */
export function reviewSeedKey(seed: string, id: string): string {
  return createHash("md5").update(`${seed}${id}`, "utf8").digest("hex");
}

export class ReviewService {
  constructor(
    private readonly repository: ReviewRepository,
    private readonly terms: TermRepository,
    private readonly encounters: EncounterRepository,
    private readonly captures: CaptureRepository,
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
    const term = await this.terms.findById(termId);
    if (!term) throw new AppError("TERM_NOT_FOUND", "Term was not found.", 404);
    return {
      term: { id: term.id, canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech },
      reviews: await this.repository.listByTerm(termId),
    };
  }

  /** Today's count against the standing goal, plus a quick read on the waiting queue. */
  async progress(goal: number, intervalDays = DEFAULT_REVIEW_INTERVAL_DAYS, now = this.now()): Promise<ReviewProgress> {
    const dayStart = startOfAppDay(now);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const counts = await this.repository.progressCounts({
      dayStart,
      dayEnd,
      cutoff: new Date(now.getTime() - intervalDays * DAY_MS),
    });
    return {
      ...counts,
      goal,
      intervalDays,
      progressPercent: goal > 0 ? Math.min(100, Math.round((counts.today / goal) * 100)) : 0,
      goalMet: goal > 0 && counts.today >= goal,
    };
  }

  async next(input: NextReviewInput = {}, intervalDays = DEFAULT_REVIEW_INTERVAL_DAYS) {
    const states = await this.repository.listReviewableTerms(
      input.captureSessionId ? { captureSessionId: input.captureSessionId } : {},
    );
    if (states.length === 0) return emptyReview("no_rated_encounters");
    const recognitions = input.recognitions?.length ? new Set<ReviewRecognitionFilter>(input.recognitions) : null;
    const matching = states.filter(state => !recognitions || recognitions.has(state.recognition));
    if (matching.length === 0) return emptyReview("no_matches");

    const excludedTermIds = new Set(input.excludedTermIds ?? []);
    const unseen = matching.filter(state => !excludedTermIds.has(state.termId));
    if (unseen.length === 0) return emptyReview("all_seen");

    const reviewedAfter = new Date(this.now().getTime() - intervalDays * DAY_MS);
    const queue = input.queue ?? "waiting";
    const eligible = queue === "all"
      ? unseen
      : queue === "never"
        ? unseen.filter(state => !state.lastReviewedAt)
        : unseen.filter(state => !state.lastReviewedAt || state.lastReviewedAt.getTime() <= reviewedAfter.getTime());
    if (eligible.length === 0) return emptyReview(queue === "never" ? "no_never_reviewed" : "all_recent");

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
      candidate = await this.repository.randomEncounter(selected.termId, selected.recognition, seed, input.captureSessionId);
    }
    if (!candidate) return emptyReview("no_rated_encounters");

    const otherEncounters = await this.encounters.listOtherMeanings(
      candidate.term.id,
      candidate.encounter.id,
      5,
    );
    const primaryImageUrl = candidate.capture.objectKey
      ? await this.storage.createTemporaryReadUrl(candidate.capture.objectKey, this.temporaryUrlTtlSeconds)
      : null;
    const frameRows = candidate.capture.kind === "image"
      ? await this.captures.listFrames(candidate.capture.id)
      : [];
    const frames = await presignPublicFrames({
      frames: frameRows,
      primaryImageUrl,
      storage: this.storage,
      temporaryUrlTtlSeconds: this.temporaryUrlTtlSeconds,
    });
    const frameId = resolveEncounterFrameId({
      frames,
      captureMediaId: candidate.encounter.captureMediaId,
      forms: [candidate.encounter.surfaceForm, candidate.term.canonicalForm],
      contextTexts: [candidate.threadItem?.text, candidate.capture.contextText],
    });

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
          threadItem: candidate.threadItem,
          frameId,
          capture: {
            id: candidate.capture.id,
            status: candidate.capture.status,
            kind: candidate.capture.kind,
            textContent: candidate.capture.textContent,
            contextText: candidate.capture.contextText,
            translation: candidate.capture.translation,
            sourceType: candidate.capture.sourceType,
            sourceTitle: candidate.capture.sourceTitle,
            sourceDetail: candidate.capture.sourceDetail,
            sourceUrl: candidate.capture.sourceUrl,
            subtitleStartMs: candidate.capture.subtitleStartMs,
            subtitleEndMs: candidate.capture.subtitleEndMs,
            uploadedAt: candidate.capture.uploadedAt,
            imageUrl: primaryImageUrl,
            frames,
          },
        },
        otherEncounters,
      },
      reason: null,
    };
  }
}

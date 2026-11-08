import { api } from "@/lib/api-client";
import type { Recognition, ReviewNextResponse, ReviewProgress, ReviewRecognitionFilter, TermReview, TermReviewList } from "@/types/api";

export type NextReviewOptions = {
  recognitions: ReviewRecognitionFilter[];
  excludedTermIds: string[];
  includeRecent: boolean;
  seed: string;
  captureSessionId?: string;
};

export function createReviewSeed(): string {
  const uuid = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "";
  const base = uuid ? uuid.replaceAll("-", "") : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return base.slice(0, 12);
}

export function nextReviewCandidate(input: NextReviewOptions) {
  return api<ReviewNextResponse>("/api/v1/reviews/next", {
    method: "POST",
    body: JSON.stringify({
      recognition: input.recognitions,
      excludedTermIds: input.excludedTermIds,
      includeRecent: input.includeRecent,
      seed: input.seed,
      ...(input.captureSessionId ? { captureSessionId: input.captureSessionId } : {}),
    }),
  });
}

export function createReview(termId: string, input: { encounterId?: string | null; recognition: Recognition; note: string | null }) {
  return api<{ review: TermReview }>(`/api/v1/terms/${termId}/reviews`, { method: "POST", body: JSON.stringify(input) });
}

export function listTermReviews(termId: string) {
  return api<TermReviewList>(`/api/v1/terms/${termId}/reviews`);
}

export function getReviewProgress() {
  return api<ReviewProgress>("/api/v1/reviews/progress");
}

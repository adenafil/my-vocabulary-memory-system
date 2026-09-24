import { api } from "@/lib/api-client";
import type { Recognition, ReviewNextResponse, TermReview } from "@/types/api";

export type NextReviewOptions = {
  recognitions: Recognition[];
  excludedTermIds: string[];
  includeRecent: boolean;
};

export function nextReviewCandidate(input: NextReviewOptions) {
  return api<ReviewNextResponse>("/api/v1/reviews/next", {
    method: "POST",
    body: JSON.stringify({
      recognition: input.recognitions,
      excludedTermIds: input.excludedTermIds,
      includeRecent: input.includeRecent,
    }),
  });
}

export function createReview(termId: string, input: { encounterId?: string | null; recognition: Recognition; note: string | null }) {
  return api<{ review: TermReview }>(`/api/v1/terms/${termId}/reviews`, { method: "POST", body: JSON.stringify(input) });
}

export function listTermReviews(termId: string) {
  return api<{ reviews: TermReview[] }>(`/api/v1/terms/${termId}/reviews`);
}

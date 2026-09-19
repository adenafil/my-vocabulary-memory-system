import { api } from "@/lib/api-client";
import type { Recognition, ReviewCandidate, TermReview } from "@/types/api";

export function nextReviewCandidate(recognitions: Recognition[]) {
  const query = recognitions.length ? `?recognition=${recognitions.join(",")}` : "";
  return api<{ candidate: ReviewCandidate | null }>(`/api/v1/reviews/next${query}`);
}

export function createReview(termId: string, input: { encounterId?: string | null; recognition: Recognition; note: string | null }) {
  return api<{ review: TermReview }>(`/api/v1/terms/${termId}/reviews`, { method: "POST", body: JSON.stringify(input) });
}

export function listTermReviews(termId: string) {
  return api<{ reviews: TermReview[] }>(`/api/v1/terms/${termId}/reviews`);
}

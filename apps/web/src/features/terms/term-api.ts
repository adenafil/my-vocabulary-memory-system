import { api } from "@/lib/api-client";
import type { Encounter, Recognition, SearchHit, StatsActivity, StatsActivityYears, StatsLearning, StatsOverview, StatsReviewHealth, Term, TermDetail, TermStat, TermStatsResponse } from "@/types/api";

export function searchTerms(query: string, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ query, limit: "8" });
  return api<{ terms: Term[] }>(`/api/v1/terms?${parameters}`, signal ? { signal } : {});
}

export type TermStatSort = "frequent" | "recent" | "alpha" | "random";

export function listTermStats(input: { sort: TermStatSort; limit?: number; seed?: string; cursor?: string }) {
  const limit = input.limit ?? 50;
  const parameters = new URLSearchParams({ sort: input.sort, limit: String(limit) });
  if (input.sort === "random" && input.seed?.trim()) parameters.set("seed", input.seed.trim());
  if (input.cursor) parameters.set("cursor", input.cursor);
  return api<TermStatsResponse>(`/api/v1/stats/terms?${parameters}`);
}

export function uniqueTermStats<T extends { termId: string }>(items: T[]): T[] {
  return [...new Map(items.map((item) => [item.termId, item])).values()];
}

export function getTermDetail(id: string, order: "asc" | "desc" = "asc") {
  return api<TermDetail>(`/api/v1/terms/${id}?order=${order}`);
}

export function searchEncounters(query: string, limit = 20) {
  const parameters = new URLSearchParams({ query, limit: String(limit) });
  return api<{ encounters: SearchHit[] }>(`/api/v1/search?${parameters}`);
}

export function getStatsOverview() {
  return api<StatsOverview>("/api/v1/stats/overview");
}

export function getStatsLearning() {
  return api<StatsLearning>("/api/v1/stats/learning");
}

export type ActivityRangeInput = { days: 7 | 30 | 365 } | { start: string; end: string };

export function getStatsActivity(input: ActivityRangeInput) {
  const query = new URLSearchParams("days" in input ? { days: String(input.days) } : { start: input.start, end: input.end });
  return api<StatsActivity>(`/api/v1/stats/activity?${query}`);
}

export function getStatsActivityYears() {
  return api<StatsActivityYears>("/api/v1/stats/activity/years");
}

export function getStatsReviewHealth() {
  return api<StatsReviewHealth>("/api/v1/stats/review-health");
}

export function createTerm(input: { canonicalForm: string; partOfSpeech: string | null }) {
  return api<{ term: Term }>("/api/v1/terms", { method: "POST", body: JSON.stringify(input) });
}

export function updateTerm(id: string, input: { canonicalForm?: string; partOfSpeech?: string | null; generalNote?: string | null }) {
  return api<{ term: Term }>(`/api/v1/terms/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function mergeTerms(sourceId: string, input: { targetTermId: string; generalNote?: string | null }) {
  return api<{ term: Term; movedEncounters: number; movedReviews: number }>(`/api/v1/terms/${sourceId}/merge`, { method: "POST", body: JSON.stringify(input) });
}

export function createEncounter(captureId: string, input: { termId: string; captureMediaId?: string | null; threadItemId?: string | null; surfaceForm: string | null; meaningInContext: string | null; recognition: Recognition | null; note: string | null }) {
  return api<{ encounter: Encounter }>(`/api/v1/captures/${captureId}/encounters`, { method: "POST", body: JSON.stringify(input) });
}

export type ImportEncountersItem = {
  termId?: string | null;
  canonicalForm: string;
  partOfSpeech?: string | null;
  surfaceForm?: string | null;
  meaningInContext?: string | null;
  recognition?: Recognition | null;
  note?: string | null;
};

export type ImportEncountersResult = {
  createdTerms: number;
  reusedTerms: number;
  createdEncounters: number;
  skipped: number;
  translationSaved: boolean;
  items: Array<{
    canonicalForm: string;
    termId: string;
    termStatus: "created" | "reused";
    encounterId: string | null;
    encounterStatus: "created" | "skipped";
  }>;
};

export function importEncounters(captureId: string, input: { captureMediaId?: string | null; threadItemId?: string | null; translation?: string; items: ImportEncountersItem[] }) {
  return api<ImportEncountersResult>(`/api/v1/captures/${captureId}/encounters/import`, { method: "POST", body: JSON.stringify(input) });
}

export function deleteEncounter(id: string) {
  return api<void>(`/api/v1/encounters/${id}`, { method: "DELETE" });
}

export function updateEncounter(id: string, input: { termId?: string; surfaceForm: string | null; meaningInContext: string | null; recognition: Recognition | null; note: string | null }) {
  return api<{ encounter: Encounter }>(`/api/v1/encounters/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

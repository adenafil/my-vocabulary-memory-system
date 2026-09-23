import { api } from "@/lib/api-client";
import type { Encounter, Recognition, SearchHit, StatsActivity, StatsOverview, Term, TermDetail, TermStat } from "@/types/api";

export function searchTerms(query: string, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ query, limit: "8" });
  return api<{ terms: Term[] }>(`/api/v1/terms?${parameters}`, signal ? { signal } : {});
}

export type TermStatSort = "frequent" | "recent" | "alpha" | "random";

export function listTermStats(sort: TermStatSort, limit = 50, seed?: string) {
  const parameters = new URLSearchParams({ sort, limit: String(limit) });
  if (sort === "random" && seed?.trim()) parameters.set("seed", seed.trim());
  return api<{ terms: TermStat[] }>(`/api/v1/stats/terms?${parameters}`);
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

export function getStatsActivity(days: 7 | 30 | 365) {
  return api<StatsActivity>(`/api/v1/stats/activity?days=${days}`);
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

export function createEncounter(captureId: string, input: { termId: string; surfaceForm: string | null; meaningInContext: string | null; recognition: Recognition | null; note: string | null }) {
  return api<{ encounter: Encounter }>(`/api/v1/captures/${captureId}/encounters`, { method: "POST", body: JSON.stringify(input) });
}

export function deleteEncounter(id: string) {
  return api<void>(`/api/v1/encounters/${id}`, { method: "DELETE" });
}

export function updateEncounter(id: string, input: { termId?: string; surfaceForm: string | null; meaningInContext: string | null; recognition: Recognition | null; note: string | null }) {
  return api<{ encounter: Encounter }>(`/api/v1/encounters/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

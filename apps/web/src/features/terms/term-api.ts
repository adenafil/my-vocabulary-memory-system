import { api } from "@/lib/api-client";
import type { Encounter, Recognition, Term } from "@/types/api";

export function searchTerms(query: string, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ query, limit: "8" });
  return api<{ terms: Term[] }>(`/api/v1/terms?${parameters}`, signal ? { signal } : {});
}

export function createTerm(input: { canonicalForm: string; partOfSpeech: string | null }) {
  return api<{ term: Term }>("/api/v1/terms", { method: "POST", body: JSON.stringify(input) });
}

export function createEncounter(captureId: string, input: { termId: string; surfaceForm: string | null; meaningInContext: string | null; recognition: Recognition | null; note: string | null }) {
  return api<{ encounter: Encounter }>(`/api/v1/captures/${captureId}/encounters`, { method: "POST", body: JSON.stringify(input) });
}

export function deleteEncounter(id: string) {
  return api<void>(`/api/v1/encounters/${id}`, { method: "DELETE" });
}

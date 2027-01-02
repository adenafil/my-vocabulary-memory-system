import { api } from "@/lib/api-client";
import type { CaptureSession, SessionTermEntry, SessionTermPage, SessionTermPositionResponse, SessionTermSort, SessionTermSortResponse } from "@/types/api";

export type { SessionTermSort } from "@/types/api";

const SESSION_TERM_PROMPT_PAGE_SIZE = 50;
const MAX_SESSION_TERM_PROMPT_PAGES = 100;

export type SessionInput = Pick<CaptureSession, "name" | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl" | "encounteredAt">;
export function listSessions(input: { cursor?: string; limit?: number; query?: string; signal?: AbortSignal } = {}) {
  const parameters = new URLSearchParams();
  if (input.limit) parameters.set("limit", String(input.limit));
  if (input.cursor) parameters.set("cursor", input.cursor);
  if (input.query) parameters.set("query", input.query);
  const suffix = parameters.size > 0 ? `?${parameters}` : "";
  return api<{ sessions: CaptureSession[]; nextCursor: string | null }>(`/api/v1/capture-sessions${suffix}`, input.signal ? { signal: input.signal } : {});
}
export const getSession = (id: string) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`);
export function listSessionTerms(input: { sessionId: string; sort?: SessionTermSort; limit?: number; cursor?: string; query?: string; signal?: AbortSignal }) {
  const parameters = new URLSearchParams();
  if (input.sort) parameters.set("sort", input.sort);
  if (input.limit) parameters.set("limit", String(input.limit));
  if (input.cursor) parameters.set("cursor", input.cursor);
  if (input.query) parameters.set("query", input.query);
  const suffix = parameters.size > 0 ? `?${parameters}` : "";
  return api<SessionTermPage>(
    `/api/v1/capture-sessions/${input.sessionId}/terms${suffix}`,
    input.signal ? { signal: input.signal } : {},
  );
}

/**
 * Load every page of Session terms for the AI prompt dialog. The API caps one
 * page at 50 rows, so a prompt scope loops the cursor and returns raw entries
 * for the caller to deduplicate by Term.
 */
export async function listAllSessionTerms(input: { sessionId: string; query?: string; signal?: AbortSignal }): Promise<SessionTermEntry[]> {
  const entries: SessionTermEntry[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < MAX_SESSION_TERM_PROMPT_PAGES; pageIndex += 1) {
    const page = await listSessionTerms({
      sessionId: input.sessionId,
      sort: "alpha",
      limit: SESSION_TERM_PROMPT_PAGE_SIZE,
      ...(input.query ? { query: input.query } : {}),
      ...(cursor ? { cursor } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
    entries.push(...page.entries);
    if (!page.nextCursor) return entries;
    if (seenCursors.has(page.nextCursor)) throw new Error("Could not load Session terms: the page cursor repeated.");
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  throw new Error("This Session has too many terms to load into one prompt.");
}
export function getSessionTermPosition(sessionId: string, sort: SessionTermSort, signal?: AbortSignal) {
  const parameters = new URLSearchParams({ sort });
  return api<SessionTermPositionResponse>(
    `/api/v1/capture-sessions/${sessionId}/terms/position?${parameters}`,
    signal ? { signal } : {},
  );
}
export function saveSessionTermPosition(sessionId: string, input: { sort: SessionTermSort; encounterId: string }) {
  return api<SessionTermPositionResponse>(`/api/v1/capture-sessions/${sessionId}/terms/position`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}
export function getSessionTermSort(sessionId: string, signal?: AbortSignal) {
  return api<SessionTermSortResponse>(
    `/api/v1/capture-sessions/${sessionId}/terms/sort`,
    signal ? { signal } : {},
  );
}
export function saveSessionTermSort(sessionId: string, sort: SessionTermSort) {
  return api<SessionTermSortResponse>(`/api/v1/capture-sessions/${sessionId}/terms/sort`, {
    method: "PUT",
    body: JSON.stringify({ sort }),
  });
}
export const createSession = (input: SessionInput) => api<{ session: CaptureSession }>("/api/v1/capture-sessions", { method: "POST", body: JSON.stringify(input) });
export const updateSession = (id: string, input: Partial<SessionInput>) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`, { method: "PATCH", body: JSON.stringify(input) });
export const setSessionPinned = (id: string, pinned: boolean) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}/pin`, { method: "PATCH", body: JSON.stringify({ pinned }) });
export const deleteSession = (id: string, disposition: "detach" | "delete") => api<void>(`/api/v1/capture-sessions/${id}?captureDisposition=${disposition}`, { method: "DELETE" });
/** Matches bulkDeleteCaptureSessionsSchema: at most 200 sessions per request. */
const BULK_SESSION_BATCH_SIZE = 200;
export async function deleteSessions(sessionIds: string[], disposition: "detach" | "delete") {
  const ids = [...new Set(sessionIds)];
  let deletedCount = 0;
  for (let index = 0; index < ids.length; index += BULK_SESSION_BATCH_SIZE) {
    const result = await api<{ deletedCount: number }>("/api/v1/capture-sessions/bulk-delete", {
      method: "POST",
      body: JSON.stringify({
        sessionIds: ids.slice(index, index + BULK_SESSION_BATCH_SIZE),
        captureDisposition: disposition,
      }),
    });
    deletedCount += result.deletedCount;
  }
  return { deletedCount };
}
export const createUploadBatch = (expectedCount: number, captureSessionId: string | null) => api<{ batch: { id: string } }>("/api/v1/capture-upload-batches", { method: "POST", body: JSON.stringify({ expectedCount, captureSessionId }) });

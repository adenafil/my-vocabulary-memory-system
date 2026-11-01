import { api } from "@/lib/api-client";
import type { CaptureSession } from "@/types/api";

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
export const createSession = (input: SessionInput) => api<{ session: CaptureSession }>("/api/v1/capture-sessions", { method: "POST", body: JSON.stringify(input) });
export const updateSession = (id: string, input: Partial<SessionInput>) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`, { method: "PATCH", body: JSON.stringify(input) });
export const setSessionPinned = (id: string, pinned: boolean) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}/pin`, { method: "PATCH", body: JSON.stringify({ pinned }) });
export const deleteSession = (id: string, disposition: "detach" | "delete") => api<void>(`/api/v1/capture-sessions/${id}?captureDisposition=${disposition}`, { method: "DELETE" });
export const createUploadBatch = (expectedCount: number, captureSessionId: string | null) => api<{ batch: { id: string } }>("/api/v1/capture-upload-batches", { method: "POST", body: JSON.stringify({ expectedCount, captureSessionId }) });

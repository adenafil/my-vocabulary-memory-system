import { api } from "@/lib/api-client";
import type { CaptureSession } from "@/types/api";

export type SessionInput = Pick<CaptureSession, "name" | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl" | "encounteredAt">;
export function listSessions(input: { cursor?: string; limit?: number } = {}) {
  const query = new URLSearchParams();
  if (input.limit) query.set("limit", String(input.limit));
  if (input.cursor) query.set("cursor", input.cursor);
  const suffix = query.size > 0 ? `?${query}` : "";
  return api<{ sessions: CaptureSession[]; nextCursor: string | null }>(`/api/v1/capture-sessions${suffix}`);
}
/** Fetches every page so lookups that need the complete list (e.g. the capture page session picker) never truncate. */
export async function listAllSessions(): Promise<{ sessions: CaptureSession[] }> {
  const sessions: CaptureSession[] = [];
  let cursor: string | undefined;
  do {
    const page = await listSessions(cursor ? { cursor } : {});
    sessions.push(...page.sessions);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { sessions };
}
export const getSession = (id: string) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`);
export const createSession = (input: SessionInput) => api<{ session: CaptureSession }>("/api/v1/capture-sessions", { method: "POST", body: JSON.stringify(input) });
export const updateSession = (id: string, input: Partial<SessionInput>) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`, { method: "PATCH", body: JSON.stringify(input) });
export const deleteSession = (id: string, disposition: "detach" | "delete") => api<void>(`/api/v1/capture-sessions/${id}?captureDisposition=${disposition}`, { method: "DELETE" });
export const createUploadBatch = (expectedCount: number, captureSessionId: string | null) => api<{ batch: { id: string } }>("/api/v1/capture-upload-batches", { method: "POST", body: JSON.stringify({ expectedCount, captureSessionId }) });

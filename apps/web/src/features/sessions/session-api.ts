import { api } from "@/lib/api-client";
import type { CaptureSession } from "@/types/api";

export type SessionInput = Pick<CaptureSession, "name" | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl" | "encounteredAt">;
export const listSessions = () => api<{ sessions: CaptureSession[] }>("/api/v1/capture-sessions");
export const getSession = (id: string) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`);
export const createSession = (input: SessionInput) => api<{ session: CaptureSession }>("/api/v1/capture-sessions", { method: "POST", body: JSON.stringify(input) });
export const updateSession = (id: string, input: Partial<SessionInput>) => api<{ session: CaptureSession }>(`/api/v1/capture-sessions/${id}`, { method: "PATCH", body: JSON.stringify(input) });
export const deleteSession = (id: string, disposition: "detach" | "delete") => api<void>(`/api/v1/capture-sessions/${id}?captureDisposition=${disposition}`, { method: "DELETE" });
export const createUploadBatch = (expectedCount: number, captureSessionId: string | null) => api<{ batch: { id: string } }>("/api/v1/capture-upload-batches", { method: "POST", body: JSON.stringify({ expectedCount, captureSessionId }) });

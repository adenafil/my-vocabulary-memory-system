import { api } from "@/lib/api-client";
import type { SubtitleImport } from "@/types/api";

export function listActiveSubtitleImports(input?: { captureSessionId?: string }) {
  const query = new URLSearchParams();
  if (input?.captureSessionId) query.set("captureSessionId", input.captureSessionId);
  const suffix = query.size > 0 ? `?${query}` : "";
  return api<{ imports: SubtitleImport[] }>(`/api/v1/subtitle-imports${suffix}`);
}

export function uploadSubtitleFile(file: File, captureSessionId?: string | null) {
  const body = new FormData();
  body.set("file", file);
  if (captureSessionId) body.set("captureSessionId", captureSessionId);
  return api<{ import: SubtitleImport }>("/api/v1/subtitle-imports", { method: "POST", body });
}

export function cancelSubtitleImport(id: string) {
  return api<{ import: SubtitleImport }>(`/api/v1/subtitle-imports/${id}/cancel`, { method: "POST" });
}

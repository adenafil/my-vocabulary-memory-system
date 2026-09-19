import { api } from "@/lib/api-client";
import type { Capture, CaptureStatus } from "@/types/api";

export function listCaptures(input: { status: CaptureStatus; cursor?: string }) {
  const query = new URLSearchParams({ status: input.status, limit: "20" });
  if (input.cursor) query.set("cursor", input.cursor);
  return api<{ captures: Capture[]; nextCursor: string | null }>(`/api/v1/captures?${query}`);
}

export function getCapture(id: string) {
  return api<{ capture: Capture }>(`/api/v1/captures/${id}`);
}

export function updateCapture(id: string, input: Record<string, string | null>) {
  return api<{ capture: Capture }>(`/api/v1/captures/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function uploadCapture(file: File) {
  const body = new FormData();
  body.set("image", file);
  return api<{ capture: Capture }>("/api/v1/captures", { method: "POST", body });
}

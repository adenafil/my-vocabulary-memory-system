import { api } from "@/lib/api-client";
import type { RemoteCue, RemoteCuePage, RemoteFrameResult, VideoImport } from "@/types/api";

export type CreateRemoteImportInput = {
  clientRequestId: string;
  filename: string;
  sourceSizeBytes: number;
  deviceName: string;
  sourceTitle?: string | null;
  captureSessionId?: string | null;
  offsetMs?: number;
  burnSubtitle?: boolean;
  subtitleTrackIndex?: number | null;
  subtitleLanguage?: string | null;
  srt: Blob;
  srtFilename: string;
};

export function createRemoteImport(input: CreateRemoteImportInput, signal?: AbortSignal) {
  const body = new FormData();
  body.set("clientRequestId", input.clientRequestId);
  body.set("filename", input.filename);
  body.set("sourceSizeBytes", String(input.sourceSizeBytes));
  body.set("deviceName", input.deviceName);
  if (input.sourceTitle?.trim()) body.set("sourceTitle", input.sourceTitle.trim());
  if (input.captureSessionId) body.set("captureSessionId", input.captureSessionId);
  if (input.offsetMs) body.set("offsetMs", String(input.offsetMs));
  if (input.burnSubtitle === false) body.set("burnSubtitle", "false");
  if (input.subtitleTrackIndex !== undefined && input.subtitleTrackIndex !== null) {
    body.set("subtitleTrackIndex", String(input.subtitleTrackIndex));
  }
  if (input.subtitleLanguage) body.set("subtitleLanguage", input.subtitleLanguage);
  body.set("srt", input.srt, input.srtFilename);
  return apiRequest<{ import: VideoImport }>("/api/v1/remote/video-imports", {
    method: "POST",
    body,
    ...(signal ? { signal } : {}),
  });
}

export function getRemoteImport(id: string, signal?: AbortSignal) {
  return apiRequest<{ import: VideoImport }>(
    `/api/v1/remote/video-imports/${id}`,
    signal ? { signal } : {},
  );
}

export function startRemoteImport(id: string, signal?: AbortSignal) {
  return apiRequest<{ import: VideoImport }>(`/api/v1/remote/video-imports/${id}/start`, {
    method: "POST",
    ...(signal ? { signal } : {}),
  });
}

export function listRemoteCues(
  id: string,
  query: { status?: "pending" | "failed" | "all"; afterPosition?: number; limit?: number } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  params.set("status", query.status ?? "pending");
  params.set("afterPosition", String(query.afterPosition ?? -1));
  params.set("limit", String(query.limit ?? 50));
  return apiRequest<RemoteCuePage>(
    `/api/v1/remote/video-imports/${id}/cues?${params}`,
    signal ? { signal } : {},
  );
}

export function uploadRemoteFrame(
  importId: string,
  cueId: string,
  frame: Blob,
  signal?: AbortSignal,
) {
  return apiRequest<RemoteFrameResult>(
    `/api/v1/remote/video-imports/${importId}/cues/${cueId}/frame`,
    {
      method: "POST",
      headers: { "content-type": "image/webp" },
      body: frame,
      ...(signal ? { signal } : {}),
    },
  );
}

export function failRemoteCue(
  importId: string,
  cueId: string,
  message: string,
  signal?: AbortSignal,
) {
  return apiRequest<{ import: VideoImport }>(
    `/api/v1/remote/video-imports/${importId}/cues/${cueId}/fail`,
    {
      method: "POST",
      body: JSON.stringify({ message: message.slice(0, 2_000) || "Frame extraction failed." }),
      ...(signal ? { signal } : {}),
    },
  );
}

export function completeRemoteImport(id: string, signal?: AbortSignal) {
  return apiRequest<{ import: VideoImport }>(`/api/v1/remote/video-imports/${id}/complete`, {
    method: "POST",
    ...(signal ? { signal } : {}),
  });
}

export function cancelRemoteImport(id: string, removeFrames = false, signal?: AbortSignal) {
  return apiRequest<{ import: VideoImport }>(`/api/v1/remote/video-imports/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({ removeFrames }),
    ...(signal ? { signal } : {}),
  });
}

export function retryRemoteImport(id: string, signal?: AbortSignal) {
  return apiRequest<{ import: VideoImport }>(`/api/v1/remote/video-imports/${id}/retry`, {
    method: "POST",
    ...(signal ? { signal } : {}),
  });
}

export type { RemoteCue };

function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return api<T>(path, init);
}

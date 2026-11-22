import { api } from "@/lib/api-client";
import type { VideoFile, VideoImport, VideoProbe, YouTubeCookieStatus, YouTubeInspection } from "@/types/api";

export function listVideoFiles() {
  return api<{ files: VideoFile[] }>("/api/v1/video-files");
}

export function inspectVideo(filename: string) {
  const query = new URLSearchParams({ filename });
  return api<{ video: VideoProbe }>(`/api/v1/video-files/tracks?${query}`);
}

export type YouTubeTrackPreference = {
  origin: "manual" | "auto";
  language: string;
} | null;

export function inspectYouTube(url: string, preferred: YouTubeTrackPreference = null) {
  const query = new URLSearchParams({ url });
  if (preferred) {
    query.set("origin", preferred.origin);
    query.set("language", preferred.language);
  }
  return api<{ youtube: YouTubeInspection }>(`/api/v1/video-files/youtube?${query}`);
}

export function getYouTubeCookies() {
  return api<{ cookies: YouTubeCookieStatus }>("/api/v1/youtube/cookies");
}

export function uploadYouTubeCookies(file: File) {
  const body = new FormData();
  body.set("file", file);
  return api<{ cookies: YouTubeCookieStatus }>("/api/v1/youtube/cookies", {
    method: "PUT",
    body,
  });
}

export function clearYouTubeCookies() {
  return api<{ cookies: YouTubeCookieStatus }>("/api/v1/youtube/cookies", {
    method: "DELETE",
  });
}

export type CreateYouTubeImportInput = {
  url: string;
  captureSessionId?: string | null;
  createSession?: boolean;
  language?: string | null;
  origin?: "manual" | "auto" | null;
  /** 480 or 720; defaults to 480 when omitted. */
  videoHeight?: 480 | 720 | null;
  /** When false, only timestamped moments are created; frames stay on demand. */
  captureFrames?: boolean;
};

export function createYouTubeImport(input: CreateYouTubeImportInput) {
  return api<{ import: VideoImport }>("/api/v1/video-imports/youtube", {
    method: "POST",
    body: JSON.stringify({
      url: input.url,
      ...(input.captureSessionId ? { captureSessionId: input.captureSessionId } : {}),
      ...(input.createSession ? { createSession: true } : {}),
      ...(input.language ? { language: input.language } : {}),
      ...(input.origin ? { origin: input.origin } : {}),
      ...(input.videoHeight ? { videoHeight: input.videoHeight } : {}),
      ...(input.captureFrames !== undefined ? { captureFrames: input.captureFrames } : {}),
    }),
  });
}

export type CreateVideoImportInput = {
  filename: string;
  captureSessionId?: string | null;
  sourceTitle?: string | null;
  subtitleSource: "embedded" | "upload";
  trackIndex?: number | null;
  offsetMs?: number;
  burnSubtitle?: boolean;
  srt?: File | null;
};

export function createVideoImport(input: CreateVideoImportInput) {
  const body = new FormData();
  body.set("filename", input.filename);
  body.set("subtitleSource", input.subtitleSource);
  if (input.captureSessionId) body.set("captureSessionId", input.captureSessionId);
  if (input.sourceTitle?.trim()) body.set("sourceTitle", input.sourceTitle.trim());
  if (input.trackIndex !== undefined && input.trackIndex !== null) body.set("trackIndex", String(input.trackIndex));
  if (input.offsetMs !== undefined && input.offsetMs !== 0) body.set("offsetMs", String(input.offsetMs));
  if (input.burnSubtitle !== undefined) body.set("burnSubtitle", String(input.burnSubtitle));
  if (input.srt) body.set("srt", input.srt);
  return api<{ import: VideoImport }>("/api/v1/video-imports", { method: "POST", body });
}

export function listVideoImports(input?: { captureSessionId?: string }) {
  const query = new URLSearchParams();
  if (input?.captureSessionId) query.set("captureSessionId", input.captureSessionId);
  const suffix = query.size > 0 ? `?${query}` : "";
  return api<{ imports: VideoImport[] }>(`/api/v1/video-imports${suffix}`);
}

export function cancelVideoImport(id: string, removeFrames = false) {
  return api<{ import: VideoImport }>(`/api/v1/video-imports/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({ removeFrames }),
  });
}

export function retryVideoImport(id: string) {
  return api<{ import: VideoImport }>(`/api/v1/video-imports/${id}/retry`, { method: "POST" });
}

export function runVideoImport(id: string) {
  return api<{ import: VideoImport }>(`/api/v1/video-imports/${id}/run`, { method: "POST" });
}

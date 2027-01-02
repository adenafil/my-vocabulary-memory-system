import { api } from "@/lib/api-client";
import type { Capture, CaptureKind, CaptureStatus, ExploreCapture, PdfTextSpan } from "@/types/api";

export type PdfPageUploadMetadata = {
  pageNumber: number;
  pageCount: number;
  documentName: string;
  pageText: string;
  textSpans: PdfTextSpan[];
};

export type CaptureSort = "default" | "oldest" | "newest" | "random";

export function listCaptures(input: { status: CaptureStatus; cursor?: string; captureSessionId?: string | null; sort?: CaptureSort; seed?: string; query?: string; limit?: number; signal?: AbortSignal }) {
  const query = new URLSearchParams({ status: input.status, limit: String(input.limit ?? 20) });
  if (input.sort && input.sort !== "default") query.set("sort", input.sort);
  if (input.seed) query.set("seed", input.seed);
  if (input.query) query.set("query", input.query);
  if (input.cursor) query.set("cursor", input.cursor);
  if (input.captureSessionId !== undefined) query.set("captureSessionId", input.captureSessionId ?? "none");
  return api<{ captures: Capture[]; nextCursor: string | null }>(`/api/v1/captures?${query}`, input.signal ? { signal: input.signal } : {});
}

export function getCaptureCounts(input?: { captureSessionId?: string; query?: string }) {
  const query = new URLSearchParams();
  if (input?.captureSessionId) query.set("captureSessionId", input.captureSessionId);
  if (input?.query) query.set("query", input.query);
  const suffix = query.size > 0 ? `?${query}` : "";
  return api<{ total: number; byStatus: Record<CaptureStatus, number> }>(`/api/v1/captures/counts${suffix}`);
}

export type MomentSort = "random" | "oldest" | "newest";

export function listExploreCaptures(input: { cursor?: string; limit?: number; sort: MomentSort; seed?: string }) {
  const sort = input.sort;
  if (sort === "random" && !input.seed?.trim()) {
    throw new Error("A seed is required when requesting a random Moments feed.");
  }
  const query = new URLSearchParams({ limit: String(input.limit ?? 12), sort });
  if (input.seed?.trim()) query.set("seed", input.seed.trim());
  if (input.cursor) query.set("cursor", input.cursor);
  return api<{ captures: ExploreCapture[]; nextCursor: string | null }>(`/api/v1/captures/explore?${query}`);
}

export function listSessionCaptures(input: { sessionId: string; status?: CaptureStatus | "all"; cursor?: string; sort?: CaptureSort; seed?: string; query?: string }) {
  const query = new URLSearchParams({ status: input.status ?? "all", limit: "20" });
  if (input.sort && input.sort !== "default") query.set("sort", input.sort);
  if (input.seed) query.set("seed", input.seed);
  if (input.query) query.set("query", input.query);
  if (input.cursor) query.set("cursor", input.cursor);
  return api<{ captures: Capture[]; nextCursor: string | null }>(`/api/v1/capture-sessions/${input.sessionId}/captures?${query}`);
}

/** Collapses flattened infinite-query pages by id so a repeated row can never break React keys. */
export function uniqueCaptures<T extends { id: string }>(items: T[]): T[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

export function getCapture(id: string) {
  return api<{ capture: Capture }>(`/api/v1/captures/${id}`);
}

/** Queues one timestamp-only moment for server-side frame generation. */
export function requestCaptureFrame(captureId: string) {
  return api<{ capture: Capture }>(`/api/v1/captures/${captureId}/frame`, { method: "POST" });
}

/** Matches requestCaptureFramesSchema; larger selections are split below. */
const FRAME_REQUEST_BATCH_SIZE = 50;

/** Queues several moments at once. Non-moment captures are skipped by the API. */
export async function requestCaptureFrames(captureIds: string[]) {
  let requestedCount = 0;
  let skippedCount = 0;
  for (let index = 0; index < captureIds.length; index += FRAME_REQUEST_BATCH_SIZE) {
    const result = await api<{ requestedCount: number; skippedCount: number }>("/api/v1/captures/frames", {
      method: "POST",
      body: JSON.stringify({ captureIds: captureIds.slice(index, index + FRAME_REQUEST_BATCH_SIZE) }),
    });
    requestedCount += result.requestedCount;
    skippedCount += result.skippedCount;
  }
  return { requestedCount, skippedCount };
}

/** Mirrors mergeCaptureFramesSchema: at most 19 sources plus the target frame. */
export const MAX_MERGE_FRAMES = 20;

/** Enough nearby cues per side to build any merge the API accepts. */
export const SUBTITLE_CONTEXT_MERGE_LIMIT = MAX_MERGE_FRAMES - 1;

export function mergeCaptureFrames(captureId: string, sourceCaptureIds: string[]) {
  return api<{ capture: Capture; movedEncounterCount: number }>(`/api/v1/captures/${captureId}/merge`, {
    method: "POST",
    body: JSON.stringify({ sourceCaptureIds }),
  });
}

export function splitCaptureFrames(captureId: string) {
  return api<{ capture: Capture; restoredFrameCount: number }>(`/api/v1/captures/${captureId}/split`, {
    method: "POST",
  });
}

export function captureFrameImagePath(captureId: string, frameId: string) {
  return `/api/v1/captures/${captureId}/frames/${frameId}/image`;
}

export type SubtitleContextCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
  /** Merge only pairs cues of the same kind: all images or all moments. */
  kind: CaptureKind;
};

export type SubtitleContext = {
  source: "video" | "subtitle";
  current: SubtitleContextCue;
  previous: SubtitleContextCue[];
  next: SubtitleContextCue[];
};

/** Default nearby cues per side used by Context stitching. */
export const DEFAULT_SUBTITLE_CONTEXT_LIMIT = 3;

export function getSubtitleContext(id: string, limit = DEFAULT_SUBTITLE_CONTEXT_LIMIT) {
  const query = new URLSearchParams({ limit: String(limit) });
  return api<SubtitleContext>(`/api/v1/captures/${id}/subtitle-context?${query}`);
}

export function createTextCapture(input: { textContent: string; sourceType?: string | null; sourceTitle?: string | null; sourceUrl?: string | null; captureSessionId?: string | null; clientRequestId?: string | null }) {
  return api<{ capture: Capture; duplicate?: boolean }>("/api/v1/captures/text", { method: "POST", body: JSON.stringify(input) });
}

export type TextCaptureBatchChunk = {
  id: string;
  position: number;
  textContent: string;
};

export function createTextCaptures(input: {
  batchId: string;
  chunks: TextCaptureBatchChunk[];
  sourceType?: string | null;
  sourceTitle?: string | null;
  sourceUrl?: string | null;
  captureSessionId?: string | null;
}) {
  return api<{ captures: Capture[]; createdCount: number; duplicate: boolean }>("/api/v1/captures/text/batch", { method: "POST", body: JSON.stringify(input) });
}

export function updateCapture(id: string, input: Record<string, string | number | null>) {
  return api<{ capture: Capture }>(`/api/v1/captures/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export type SaveCaptureThreadItemInput = {
  id?: string;
  text: string;
  translation?: string | null;
  startOffset?: number | null;
  endOffset?: number | null;
};

/** Replaces the ordered paragraphs of one capture's Thread. */
export function saveCaptureThread(captureId: string, items: SaveCaptureThreadItemInput[]) {
  return api<{ capture: Capture }>(`/api/v1/captures/${captureId}/thread`, { method: "PUT", body: JSON.stringify({ items }) });
}

/** Deletes one paragraph; anchored encounters fall back to page-level. */
export function deleteCaptureThreadItem(captureId: string, itemId: string) {
  return api<{ capture: Capture }>(`/api/v1/captures/${captureId}/thread/${itemId}`, { method: "DELETE" });
}

function imageUploadBody(file: File, pdf?: PdfPageUploadMetadata) {
  const body = new FormData();
  body.set("image", file);
  if (pdf) {
    body.set("pdfPageNumber", String(pdf.pageNumber));
    body.set("pdfPageCount", String(pdf.pageCount));
    body.set("pdfDocumentName", pdf.documentName);
    body.set("pdfPageText", pdf.pageText);
    body.set("pdfTextSpans", JSON.stringify(pdf.textSpans));
  }
  return body;
}

export function uploadCapture(file: File, batch?: { id: string; position: number }, pdf?: PdfPageUploadMetadata) {
  const body = imageUploadBody(file, pdf);
  if (batch) { body.set("uploadBatchId", batch.id); body.set("batchPosition", String(batch.position)); }
  return api<{ capture: Capture; duplicate: boolean }>("/api/v1/captures", { method: "POST", body });
}

export type CaptureUploadSummary = Pick<Capture, "id" | "status" | "mimeType" | "byteSize" | "width" | "height" | "uploadedAt">;

/** Replaces the content of an existing image capture in place, keeping its identity and metadata. */
export function replaceCaptureImage(captureId: string, file: File, pdf?: PdfPageUploadMetadata) {
  const body = imageUploadBody(file, pdf);
  return api<{ capture: CaptureUploadSummary; duplicate: boolean }>(`/api/v1/captures/${captureId}/image`, { method: "PUT", body });
}

/** Clears the content of a capture while keeping the capture, metadata, and linked encounters. */
export function clearCaptureContent(captureId: string) {
  return api<{ capture: Capture }>(`/api/v1/captures/${captureId}/content`, { method: "DELETE" });
}

export const deleteCapture = (id: string) => api<void>(`/api/v1/captures/${id}`, { method: "DELETE" });

/** Matches bulkDeleteCapturesSchema and setCaptureSessionSchema. */
const BULK_CAPTURE_BATCH_SIZE = 200;

export async function deleteCaptures(captureIds: string[]) {
  let deletedCount = 0;
  for (let index = 0; index < captureIds.length; index += BULK_CAPTURE_BATCH_SIZE) {
    const result = await api<{ deletedCount: number }>("/api/v1/captures/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ captureIds: captureIds.slice(index, index + BULK_CAPTURE_BATCH_SIZE) }),
    });
    deletedCount += result.deletedCount;
  }
  return { deletedCount };
}

export async function setCaptureSession(captureIds: string[], captureSessionId: string | null, sourceStrategy: "adopt_destination" | "preserve_current") {
  let updatedCount = 0;
  for (let index = 0; index < captureIds.length; index += BULK_CAPTURE_BATCH_SIZE) {
    const result = await api<{ updatedCount: number }>("/api/v1/captures/session", {
      method: "PATCH",
      body: JSON.stringify({
        captureIds: captureIds.slice(index, index + BULK_CAPTURE_BATCH_SIZE),
        captureSessionId,
        sourceStrategy,
      }),
    });
    updatedCount += result.updatedCount;
  }
  return { updatedCount };
}

export type OcrRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OcrExtraction = {
  text: string;
  psm: number;
  confidence: number;
  /** Words the extraction itself scored below its trust threshold. */
  weakWords: number;
  /** Letter-bearing noise fragments removed from the returned text, when any. */
  noiseWords?: number;
};

export function extractCaptureText(id: string, region: OcrRegion) {
  return api<OcrExtraction>(`/api/v1/captures/${id}/ocr`, { method: "POST", body: JSON.stringify({ region }) });
}

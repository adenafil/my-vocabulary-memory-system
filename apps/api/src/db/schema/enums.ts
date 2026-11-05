import { pgEnum } from "drizzle-orm/pg-core";

export const captureStatusValues = ["inbox", "in_progress", "curated", "archived"] as const;
export const captureKindValues = ["image", "text", "moment"] as const;
export const captureFrameStatusValues = ["queued", "processing", "failed"] as const;
export const recognitionValues = ["unknown", "familiar", "uncertain", "known"] as const;
export const contextSourceValues = ["manual", "ocr", "subtitle", "subtitle_auto"] as const;
export const ocrStatusValues = [
  "pending",
  "applied",
  "suggested",
  "empty",
  "failed",
  "skipped",
  "dismissed",
  "not_applicable",
] as const;
export const subtitleImportStatusValues = ["queued", "processing", "completed", "failed", "canceled"] as const;
export const subtitleCueStatusValues = ["pending", "imported"] as const;
export const videoImportStatusValues = [
  "queued",
  "preparing",
  "processing",
  "completed",
  "failed",
  "canceled",
] as const;
export const videoCueStatusValues = [
  "pending",
  "processing",
  "completed",
  "failed",
  "skipped",
] as const;
export const videoSubtitleSourceValues = ["embedded", "upload", "youtube"] as const;
export const videoSubtitleOriginValues = ["manual", "auto"] as const;
export const videoSourceKindValues = ["server_inbox", "device_remote", "youtube_url"] as const;
export const apiKeyScopeValues = ["video_import"] as const;

export const captureStatusEnum = pgEnum("capture_status", captureStatusValues);
export const captureKindEnum = pgEnum("capture_kind", captureKindValues);
export const captureFrameStatusEnum = pgEnum("capture_frame_status", captureFrameStatusValues);
export const recognitionEnum = pgEnum("recognition", recognitionValues);
export const contextSourceEnum = pgEnum("capture_context_source", contextSourceValues);
export const ocrStatusEnum = pgEnum("capture_ocr_status", ocrStatusValues);
export const subtitleImportStatusEnum = pgEnum("subtitle_import_status", subtitleImportStatusValues);
export const subtitleCueStatusEnum = pgEnum("subtitle_cue_status", subtitleCueStatusValues);
export const videoImportStatusEnum = pgEnum("video_import_status", videoImportStatusValues);
export const videoCueStatusEnum = pgEnum("video_cue_status", videoCueStatusValues);
export const videoSubtitleSourceEnum = pgEnum("video_subtitle_source", videoSubtitleSourceValues);
export const videoSubtitleOriginEnum = pgEnum("video_subtitle_origin", videoSubtitleOriginValues);
export const videoSourceKindEnum = pgEnum("video_source_kind", videoSourceKindValues);
export const apiKeyScopeEnum = pgEnum("api_key_scope", apiKeyScopeValues);

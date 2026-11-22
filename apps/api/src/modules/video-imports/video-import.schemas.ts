import { z } from "zod";

export const videoFilenameSchema = z.string().trim().min(1).max(500);

export const videoFileTracksQuerySchema = z.strictObject({
  filename: videoFilenameSchema,
});

export const videoImportIdSchema = z.strictObject({
  importId: z.uuid(),
});

export const videoImportListQuerySchema = z.strictObject({
  captureSessionId: z.uuid().optional(),
});

export const createVideoImportFormSchema = z.strictObject({
  filename: videoFilenameSchema,
  captureSessionId: z.uuid().optional(),
  sourceTitle: z.string().trim().max(500).optional(),
  subtitleSource: z.enum(["embedded", "upload"]),
  trackIndex: z.coerce.number().int().min(0).optional(),
  offsetMs: z.coerce.number().int().min(-3_600_000).max(3_600_000).optional(),
  burnSubtitle: z.enum(["true", "false"]).optional(),
});

export const cancelVideoImportSchema = z.strictObject({
  removeFrames: z.boolean().optional(),
});

export const youtubeUrlSchema = z.string().trim().min(1).max(2_000);

const youtubeCaptionPreference = {
  language: z.string().trim().min(1).max(50).optional(),
  origin: z.enum(["manual", "auto"]).optional(),
};

export const inspectYouTubeQuerySchema = z.strictObject({
  url: youtubeUrlSchema,
  ...youtubeCaptionPreference,
});

export const createYouTubeImportSchema = z.strictObject({
  url: youtubeUrlSchema,
  ...youtubeCaptionPreference,
  videoHeight: z.union([z.literal(480), z.literal(720)]).optional(),
  captureSessionId: z.uuid().optional(),
  createSession: z.boolean().optional(),
  captureFrames: z.boolean().optional(),
});

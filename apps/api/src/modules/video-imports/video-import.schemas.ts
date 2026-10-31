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

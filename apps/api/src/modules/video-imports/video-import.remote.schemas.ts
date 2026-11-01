import { z } from "zod";

const MAX_SOURCE_BYTES = 64 * 1024 * 1024 * 1024;

export const remoteVideoImportIdSchema = z.strictObject({
  importId: z.uuid(),
});

export const remoteVideoCueSchema = z.strictObject({
  importId: z.uuid(),
  cueId: z.uuid(),
});

export const createRemoteVideoImportFormSchema = z.strictObject({
  /** Client-generated idempotency key; a retried create returns the first import. */
  clientRequestId: z.string().trim().min(8).max(100),
  filename: z.string().trim().min(1).max(500),
  sourceSizeBytes: z.coerce.number().int().positive().max(MAX_SOURCE_BYTES),
  deviceName: z.string().trim().min(1).max(100),
  sourceTitle: z.string().trim().max(500).optional(),
  captureSessionId: z.uuid().optional(),
  offsetMs: z.coerce.number().int().min(-3_600_000).max(3_600_000).optional(),
  burnSubtitle: z.enum(["true", "false"]).optional(),
  subtitleTrackIndex: z.coerce.number().int().min(0).optional(),
  subtitleLanguage: z.string().trim().max(35).optional(),
});

export const remoteCueListQuerySchema = z.strictObject({
  status: z.enum(["pending", "failed", "all"]).default("pending"),
  afterPosition: z.coerce.number().int().min(-1).default(-1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const remoteCueFailureSchema = z.strictObject({
  message: z.string().trim().min(1).max(2_000),
});

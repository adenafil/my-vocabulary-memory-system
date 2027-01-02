import { z } from "zod";
import { captureStatusValues } from "../../db/schema";
import { CAPTURE_SEARCH_MAX_LENGTH } from "../captures/capture-search";

const nullableText = (maximum: number) => z.string().trim().max(maximum).nullable();
export const captureSessionInputSchema = z.strictObject({
  name: nullableText(500).optional(),
  sourceType: nullableText(100).optional(),
  sourceTitle: nullableText(500).optional(),
  sourceDetail: nullableText(1_000).optional(),
  sourceUrl: z.url().max(2_000).nullable().optional(),
  encounteredAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
export const captureSessionIdSchema = z.strictObject({ sessionId: z.uuid() });
export const captureSessionPinSchema = z.strictObject({ pinned: z.boolean() });
export const captureSessionListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  query: z.string().trim().min(1).max(200).optional(),
});
export const deleteCaptureSessionQuerySchema = z.strictObject({ captureDisposition: z.enum(["detach", "delete"]) });
export const bulkDeleteCaptureSessionsSchema = z.strictObject({
  sessionIds: z.array(z.uuid()).min(1).max(200),
  captureDisposition: z.enum(["detach", "delete"]),
});
export const createUploadBatchSchema = z.strictObject({ captureSessionId: z.uuid().nullable().optional(), expectedCount: z.number().int().min(1).max(200) });
export const sessionTermListSchema = z.strictObject({
  sort: z.enum(["recent", "alpha"]).default("recent"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  query: z.string().trim().min(1).max(200).optional(),
});
export const sessionTermPositionQuerySchema = z.strictObject({
  sort: z.enum(["recent", "alpha"]).default("recent"),
});
export const sessionTermPositionInputSchema = z.strictObject({
  sort: z.enum(["recent", "alpha"]),
  encounterId: z.uuid(),
});
export const sessionTermSortInputSchema = z.strictObject({
  sort: z.enum(["recent", "alpha"]),
});
export const sessionCaptureListSchema = z.strictObject({
  status: z.enum([...captureStatusValues, "all"]).default("all"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  sort: z.enum(["default", "oldest", "newest", "random"]).default("default"),
  seed: z.string().trim().min(1).max(100).optional(),
  query: z.string().trim().min(1).max(CAPTURE_SEARCH_MAX_LENGTH).optional(),
});

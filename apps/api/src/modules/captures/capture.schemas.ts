import { z } from "zod";
import { captureStatusValues } from "../../db/schema";

export const captureListQuerySchema = z.strictObject({
  status: z.enum(captureStatusValues).default("inbox"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
  sort: z.enum(["default", "oldest", "newest", "random"]).default("default"),
  seed: z.string().trim().min(1).max(100).optional(),
});

export const captureIdSchema = z.strictObject({
  captureId: z.uuid(),
});

export const captureCountsQuerySchema = z.strictObject({
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
});

export const exploreQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(30).default(12),
  cursor: z.string().min(1).optional(),
  sort: z.enum(["random", "oldest", "newest"]).default("newest"),
  seed: z.string().trim().min(1).max(100).optional(),
}).refine(input => input.sort !== "random" || input.seed !== undefined, {
  path: ["seed"],
  message: "A seed is required for random order.",
});

const nullableText = z.string().trim().max(10_000).nullable();

export const createTextCaptureSchema = z.strictObject({
  textContent: z.string().trim().min(1, "Text content is required.").max(10_000),
  sourceType: z.string().trim().max(100).nullable().optional(),
  sourceTitle: z.string().trim().max(500).nullable().optional(),
  sourceUrl: z.url().max(2_000).nullable().optional(),
  captureSessionId: z.uuid().nullable().optional(),
  clientRequestId: z.uuid().nullable().optional(),
});

export const updateCaptureSchema = z
  .strictObject({
    status: z.enum(captureStatusValues).optional(),
    textContent: nullableText.optional(),
    contextText: nullableText.optional(),
    translation: nullableText.optional(),
    personalNote: nullableText.optional(),
    sourceType: z.string().trim().max(100).nullable().optional(),
    sourceTitle: z.string().trim().max(500).nullable().optional(),
    sourceDetail: z.string().trim().max(1_000).nullable().optional(),
    sourceUrl: z.url().max(2_000).nullable().optional(),
    encounteredAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required.",
  });

export const setCaptureSessionSchema = z.strictObject({
  captureIds: z.array(z.uuid()).min(1).max(200),
  captureSessionId: z.uuid().nullable(),
  sourceStrategy: z.enum(["adopt_destination", "preserve_current"]),
});

export const bulkDeleteCapturesSchema = z.strictObject({ captureIds: z.array(z.uuid()).min(1).max(200) });

export const captureUploadMetadataSchema = z.strictObject({
  uploadBatchId: z.uuid().optional(),
  batchPosition: z.string().regex(/^(0|[1-9]\d*)$/, "Batch position must be a non-negative integer.").transform(Number).pipe(z.number().int().max(199)).optional(),
}).refine(
  input => (input.uploadBatchId === undefined) === (input.batchPosition === undefined),
  { message: "Upload batch id and position must be provided together." },
);

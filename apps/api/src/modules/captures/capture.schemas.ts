import { z } from "zod";
import { captureStatusValues } from "../../db/schema";

export const captureListQuerySchema = z.strictObject({
  status: z.enum(captureStatusValues).default("inbox"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
});

export const captureIdSchema = z.strictObject({
  captureId: z.uuid(),
});

export const captureCountsQuerySchema = z.strictObject({
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
});

const nullableText = z.string().trim().max(10_000).nullable();

export const createTextCaptureSchema = z.strictObject({
  textContent: z.string().trim().min(1, "Text content is required.").max(10_000),
  sourceType: z.string().trim().max(100).nullable().optional(),
  sourceTitle: z.string().trim().max(500).nullable().optional(),
  sourceUrl: z.url().max(2_000).nullable().optional(),
  captureSessionId: z.uuid().nullable().optional(),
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

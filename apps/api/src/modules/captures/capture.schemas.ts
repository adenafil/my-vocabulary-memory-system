import { z } from "zod";
import { captureStatusValues } from "../../db/schema";

export const captureListQuerySchema = z.strictObject({
  status: z.enum(captureStatusValues).default("inbox"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
});

export const captureIdSchema = z.strictObject({
  captureId: z.uuid(),
});

const nullableText = z.string().trim().max(10_000).nullable();

export const updateCaptureSchema = z
  .strictObject({
    status: z.enum(captureStatusValues).optional(),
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

import { z } from "zod";
import { recognitionValues } from "../../db/schema";

export const reviewIdSchema = z.strictObject({ reviewId: z.uuid() });

export const createReviewSchema = z.strictObject({
  encounterId: z.uuid().nullable().optional(),
  recognition: z.enum(recognitionValues),
  note: z.string().trim().max(10_000).nullable().optional(),
});

const recognitionValuesSchema = z.array(z.enum(recognitionValues)).max(4);
const parseRecognitionFilter = (value: unknown) => typeof value === "string"
  ? value.split(",").map((part) => part.trim()).filter(Boolean)
  : value;
const recognitionFilter = z.preprocess(parseRecognitionFilter, recognitionValuesSchema.min(1).optional());
const requestRecognitionFilter = z.preprocess(parseRecognitionFilter, recognitionValuesSchema.optional());

export const nextReviewQuerySchema = z.strictObject({ recognition: recognitionFilter });

export const nextReviewRequestSchema = z.strictObject({
  recognition: requestRecognitionFilter,
  excludedTermIds: z.array(z.uuid()).max(10_000).default([]),
  includeRecent: z.boolean().default(false),
});

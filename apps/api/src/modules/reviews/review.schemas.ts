import { z } from "zod";
import { recognitionValues } from "../../db/schema";

export const reviewIdSchema = z.strictObject({ reviewId: z.uuid() });

export const createReviewSchema = z.strictObject({
  encounterId: z.uuid().nullable().optional(),
  recognition: z.enum(recognitionValues),
  note: z.string().trim().max(10_000).nullable().optional(),
});

const reviewFilterValues = recognitionValues;
const reviewQueueValues = ["waiting", "never", "all"] as const;
const parseRecognitionFilter = (value: unknown) => typeof value === "string"
  ? value.split(",").map((part) => part.trim()).filter(Boolean)
  : value;
const recognitionFilter = z.preprocess(parseRecognitionFilter, z.array(z.enum(reviewFilterValues)).max(reviewFilterValues.length).min(1).optional());
const requestRecognitionFilter = z.preprocess(parseRecognitionFilter, z.array(z.enum(reviewFilterValues)).max(reviewFilterValues.length).optional());

export const nextReviewQuerySchema = z.strictObject({ recognition: recognitionFilter });

export const nextReviewRequestSchema = z.strictObject({
  recognition: requestRecognitionFilter,
  excludedTermIds: z.array(z.uuid()).max(10_000).default([]),
  queue: z.enum(reviewQueueValues).default("waiting"),
  seed: z.string().trim().min(1).max(100).optional(),
  captureSessionId: z.uuid().optional(),
});

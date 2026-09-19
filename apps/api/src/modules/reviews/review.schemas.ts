import { z } from "zod";
import { recognitionValues } from "../../db/schema";

export const reviewIdSchema = z.strictObject({ reviewId: z.uuid() });

export const createReviewSchema = z.strictObject({
  encounterId: z.uuid().nullable().optional(),
  recognition: z.enum(recognitionValues),
  note: z.string().trim().max(10_000).nullable().optional(),
});

const recognitionFilter = z.preprocess(
  (value) => typeof value === "string" ? value.split(",").map((part) => part.trim()).filter(Boolean) : value,
  z.array(z.enum(recognitionValues)).min(1).max(4).optional(),
);

export const nextReviewQuerySchema = z.strictObject({ recognition: recognitionFilter });

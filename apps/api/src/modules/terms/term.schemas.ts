import { z } from "zod";

export const termIdSchema = z.strictObject({ termId: z.uuid() });

export const termDetailQuerySchema = z.strictObject({
  order: z.enum(["asc", "desc"]).default("asc"),
});

export const termSearchSchema = z.strictObject({
  query: z.string().trim().max(200).default(""),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const createTermSchema = z.strictObject({
  canonicalForm: z.string().trim().min(1).max(200),
  partOfSpeech: z.string().trim().max(100).nullable().optional(),
  generalNote: z.string().trim().max(10_000).nullable().optional(),
});

export const updateTermSchema = z
  .strictObject({
    canonicalForm: z.string().trim().min(1).max(200).optional(),
    partOfSpeech: z.string().trim().max(100).nullable().optional(),
    generalNote: z.string().trim().max(10_000).nullable().optional(),
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required.",
  });

export const mergeTermSchema = z.strictObject({
  targetTermId: z.uuid(),
  generalNote: z.string().trim().max(10_000).nullable().optional(),
});

import { z } from "zod";

export const captureDetailsSchema = z.object({
  textContent: z.string().max(10_000),
  contextText: z.string().max(10_000),
  translation: z.string().max(10_000),
  personalNote: z.string().max(10_000),
  sourceType: z.string().max(100),
  sourceTitle: z.string().max(500),
  sourceDetail: z.string().max(1_000),
  sourceUrl: z.union([z.literal(""), z.url("Enter a valid URL.")]),
  encounteredAt: z.string(),
});

export type CaptureDetailsValues = z.infer<typeof captureDetailsSchema>;

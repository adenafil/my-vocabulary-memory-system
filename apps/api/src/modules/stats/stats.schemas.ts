import { z } from "zod";

export const statsTermsQuerySchema = z.strictObject({
  sort: z.enum(["frequent", "recent", "alpha", "random"]).default("frequent"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  seed: z.string().trim().min(1).max(64).optional(),
  cursor: z.string().min(1).max(2048).optional(),
});

export const statsActivityQuerySchema = z.strictObject({
  days: z.coerce.number().int().refine((value) => value === 7 || value === 30 || value === 365, { message: "Days must be 7, 30, or 365." }).default(30),
});

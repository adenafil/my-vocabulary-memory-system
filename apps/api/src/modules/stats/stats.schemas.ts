import { z } from "zod";

export const statsTermsQuerySchema = z.strictObject({
  sort: z.enum(["frequent", "recent", "alpha"]).default("frequent"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

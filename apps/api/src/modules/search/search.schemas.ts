import { z } from "zod";

export const searchQuerySchema = z.strictObject({
  query: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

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

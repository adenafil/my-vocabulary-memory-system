import { z } from "zod";

export const createApiKeySchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export const apiKeyIdSchema = z.strictObject({
  keyId: z.uuid(),
});

import { z } from "zod";
import { normalizeEmail, MAX_EMAIL_LENGTH } from "./email";

export const loginSchema = z.strictObject({
  email: z.string().trim().max(MAX_EMAIL_LENGTH).transform(normalizeEmail).pipe(z.email()),
  password: z.string().min(1).max(1_024),
});

export type LoginInput = z.infer<typeof loginSchema>;

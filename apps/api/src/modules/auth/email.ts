import { z } from "zod";

export const MAX_EMAIL_LENGTH = 254;

const emailAddress = z.email().max(MAX_EMAIL_LENGTH);

/** One canonical form for storage and lookup: NFKC, trimmed, lower-case. */
export function normalizeEmail(input: string): string {
  return input.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

/** Parse a CLI email argument, returning the canonical form. */
export function parseEmailAddress(input: string): string {
  const email = normalizeEmail(input);
  if (!emailAddress.safeParse(email).success) {
    throw new Error("Enter a valid email address.");
  }
  return email;
}

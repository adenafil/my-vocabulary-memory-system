import { expect, test } from "bun:test";
import { generateSessionToken, hashSessionToken } from "../../src/modules/auth/session-token";

test("generates opaque tokens and deterministic hashes", async () => {
  const first = generateSessionToken();
  const second = generateSessionToken();
  expect(first).not.toBe(second);
  expect(first).not.toContain("=");
  expect(await hashSessionToken(first)).toBe(await hashSessionToken(first));
  expect(await hashSessionToken(first)).not.toBe(first);
});

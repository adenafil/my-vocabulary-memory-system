import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { AppVariables } from "../../src/http/request-context";
import { setSessionCookie } from "../../src/modules/auth/session-cookie";

test("production session cookie uses secure browser protections", async () => {
  const app = new Hono<{ Variables: AppVariables }>();
  app.get("/", (context) => {
    setSessionCookie(
      context,
      {
        NODE_ENV: "production",
        SESSION_COOKIE_NAME: "vocabulary_session",
        SESSION_TTL_SECONDS: 3_600,
      },
      "opaque-token",
      new Date("2026-09-19T01:00:00Z"),
    );
    return context.body(null, 204);
  });

  const cookie = (await app.request("/")).headers.get("set-cookie");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("SameSite=Lax");
  expect(cookie).toContain("Path=/");
});

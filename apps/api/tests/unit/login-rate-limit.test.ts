import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { loginRateLimit } from "../../src/modules/auth/login-rate-limit";
import { AppError } from "../../src/http/errors";

function createRateLimitedApp() {
  const app = new Hono();
  app.onError((error, context) => error instanceof AppError
    ? context.json({ error: { code: error.code } }, error.status)
    : context.json({ error: { code: "INTERNAL_ERROR" } }, 500));
  app.post(
    "/login",
    loginRateLimit({
      limit: 2,
      windowMs: 60_000,
      clientKey: (context) => context.req.header("x-client-id") ?? "unknown",
      identityKey: (context) => context.req.header("x-identity-id") ?? context.req.header("x-client-id") ?? "unknown",
    }),
    (context) => context.req.header("x-login-result") === "success"
      ? context.json({ ok: true })
      : context.req.header("x-login-result") === "error"
        ? (() => { throw new Error("Database unavailable"); })()
      : context.json({ ok: false }, 401),
  );
  return app;
}

describe("login rate limit", () => {
  test("uses authenticated forwarded addresses behind the Pages proxy", async () => {
    const app = new Hono();
    app.onError((error, context) => error instanceof AppError
      ? context.json({ error: { code: error.code } }, error.status)
      : context.json({ error: { code: "INTERNAL_ERROR" } }, 500));
    app.post(
      "/login",
      loginRateLimit({ limit: 2, windowMs: 60_000, trustedProxySecret: "test-proxy-secret-that-is-long-enough" }),
      (context) => context.json({ ok: false }, 401),
    );

    const request = (clientAddress: string, username: string) => app.request("/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "2a06:98c0:3600::103",
        "x-wordkeep-client-ip": clientAddress,
        "x-wordkeep-proxy-secret": "test-proxy-secret-that-is-long-enough",
      },
      body: JSON.stringify({ username, password: "wrong" }),
    });

    expect((await request("203.0.113.10", "first")).status).toBe(401);
    expect((await request("203.0.113.10", "second")).status).toBe(401);
    expect((await request("203.0.113.10", "third")).status).toBe(429);
    expect((await request("203.0.113.11", "fourth")).status).toBe(401);
  });

  test("limits one client even when it changes usernames", async () => {
    const app = new Hono();
    app.onError((error, context) => error instanceof AppError
      ? context.json({ error: { code: error.code } }, error.status)
      : context.json({ error: { code: "INTERNAL_ERROR" } }, 500));
    app.post("/login", loginRateLimit({ limit: 2, windowMs: 60_000 }), (context) => context.json({ ok: false }, 401));

    for (const username of ["first", "second"]) {
      const response = await app.request("/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "wrong" }),
      });
      expect(response.status).toBe(401);
    }

    const blocked = await app.request("/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "third", password: "wrong" }),
    });
    expect(blocked.status).toBe(429);
  });

  test("does not count successful logins", async () => {
    const app = createRateLimitedApp();

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await app.request("/login", {
        method: "POST",
        headers: { "x-client-id": "client-a", "x-login-result": "success" },
      });
      expect(response.status).toBe(200);
    }
  });

  test("isolates failed attempts by client", async () => {
    const app = createRateLimitedApp();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await app.request("/login", { method: "POST", headers: { "x-client-id": "client-a" } })).status).toBe(401);
    }
    expect((await app.request("/login", { method: "POST", headers: { "x-client-id": "client-a" } })).status).toBe(429);
    expect((await app.request("/login", { method: "POST", headers: { "x-client-id": "client-b" } })).status).toBe(401);
  });

  test("limits one identity across multiple clients", async () => {
    const app = createRateLimitedApp();

    for (const clientId of ["client-a", "client-b"]) {
      const response = await app.request("/login", {
        method: "POST",
        headers: { "x-client-id": clientId, "x-identity-id": "owner" },
      });
      expect(response.status).toBe(401);
    }

    const blocked = await app.request("/login", {
      method: "POST",
      headers: { "x-client-id": "client-c", "x-identity-id": "owner" },
    });
    expect(blocked.status).toBe(429);
  });

  test("does not count unrelated server failures as bad credentials", async () => {
    const app = createRateLimitedApp();

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await app.request("/login", {
        method: "POST",
        headers: { "x-client-id": "client-a", "x-login-result": "error" },
      });
      expect(response.status).toBe(500);
    }
  });
});

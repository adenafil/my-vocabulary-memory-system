import { beforeAll, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

const repository = new FakeAuthRepository();
const authService = new AuthService(repository, testConfig.SESSION_TTL_SECONDS);
const app = createApp({
  config: testConfig,
  authService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});

beforeAll(async () => {
  repository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4_096,
      timeCost: 1,
    }),
  });
});

describe("HTTP application", () => {
  test("reports liveness and readiness", async () => {
    expect((await app.request("/health/live")).status).toBe(200);
    expect((await app.request("/health/ready")).status).toBe(200);
  });

  test("reports a generic readiness failure without dependency details", async () => {
    const unavailableApp = createApp({
      config: testConfig,
      authService,
      readiness: { check: async () => { throw new Error("database secret detail"); } },
      writeLog: () => {},
    });
    const response = await unavailableApp.request("/health/ready");
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("database secret detail");
  });

  test("returns a structured not found response", async () => {
    const response = await app.request("/missing");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  test("returns field validation issues", async () => {
    const response = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", details: expect.any(Array) },
    });
  });

  test("authenticates through an HttpOnly session cookie and logs out", async () => {
    expect((await app.request("/api/v1/auth/session")).status).toBe(401);

    const login = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");

    const session = await app.request("/api/v1/auth/session", { headers: { cookie: cookie! } });
    expect(session.status).toBe(200);
    expect(await session.json()).toMatchObject({ user: { username: "owner" } });

    const logout = await app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: { cookie: cookie! },
    });
    expect(logout.status).toBe(204);

    const revokedSession = await app.request("/api/v1/auth/session", {
      headers: { cookie: cookie! },
    });
    expect(revokedSession.status).toBe(401);
  });
});

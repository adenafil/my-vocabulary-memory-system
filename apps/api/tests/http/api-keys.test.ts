import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { ApiKeyService } from "../../src/modules/auth/api-key.service";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { VideoInbox } from "../../src/modules/video-imports/video-file-inbox";
import { VideoImportService } from "../../src/modules/video-imports/video-import.service";
import { FakeApiKeyRepository } from "../helpers/fake-api-key-repository";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeVideoImportRepository } from "../helpers/fake-video-import-repository";
import { testConfig } from "../helpers/test-config";

const PASSWORD = "correct horse battery staple";

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, 3600);
const keyRepository = new FakeApiKeyRepository();
const apiKeyService = new ApiKeyService(keyRepository);
const imports = new FakeVideoImportRepository();
const videoImportService = new VideoImportService({
  repository: imports,
  sessions: { findById: async () => null },
  inbox: {
    list: async () => [],
    resolve: async () => {
      throw new Error("No inbox in this test.");
    },
    delete: async () => {},
  } as unknown as VideoInbox,
  captures: { deleteMany: async () => ({ deletedCount: 0 }) },
});

const app = createApp({
  config: testConfig,
  authService,
  apiKeyService,
  videoImportService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});

let cookie = "";
let apiToken = "";
let otherCookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: "11111111-1111-4111-8111-111111111111",
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash(PASSWORD, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  authRepository.users.set("other", {
    id: "22222222-2222-4222-8222-222222222222",
    username: "other",
    email: "other@wordkeep.test",
    passwordHash: await Bun.password.hash(PASSWORD, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  keyRepository.usernames.set("11111111-1111-4111-8111-111111111111", "owner");
  keyRepository.usernames.set("22222222-2222-4222-8222-222222222222", "other");

  cookie = await login("owner@wordkeep.test");
  otherCookie = await login("other@wordkeep.test");
  const created = await createKey(cookie, "Termux");
  apiToken = (await created.json() as { token: string }).token;
});

beforeEach(() => {
  // Keys created by a test are removed; the shared token stays valid.
  for (const [id, key] of keyRepository.keys) {
    if (key.revokedAt !== null || key.name !== "Termux") keyRepository.keys.delete(id);
  }
});

describe("API keys", () => {
  test("creates a key once, stores only the hash, and lists it without the secret", async () => {
    const response = await createKey(cookie, "Laptop");
    expect(response.status).toBe(201);

    const body = await response.json() as {
      token: string;
      key: { id: string; name: string; prefix: string; scopes: string[] };
    };
    expect(body.token.startsWith("wk_")).toBe(true);
    expect(body.key.name).toBe("Laptop");
    expect(body.key.prefix.startsWith("wk_")).toBe(true);
    expect(body.key.scopes).toEqual(["video_import"]);
    expect(body.key).not.toHaveProperty("tokenHash");

    const stored = [...keyRepository.keys.values()].find((key) => key.id === body.key.id);
    expect(stored?.tokenHash).toBeTruthy();
    expect(stored?.tokenHash).not.toBe(body.token);

    const list = await app.request("/api/v1/api-keys", { headers: { cookie } });
    expect(list.status).toBe(200);
    const listed = await list.json() as { keys: Array<Record<string, unknown>> };
    expect(listed.keys.map((key) => key.name)).toContain("Laptop");
    expect(listed.keys[0]).not.toHaveProperty("tokenHash");
  });

  test("rejects invalid input, unknown keys, and cookie-only management", async () => {
    const missingName = await app.request("/api/v1/api-keys", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "" }),
    });
    expect(missingName.status).toBe(400);

    const badExpiry = await app.request("/api/v1/api-keys", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Short", expiresInDays: 0 }),
    });
    expect(badExpiry.status).toBe(400);

    const unknown = await app.request("/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111", {
      headers: { "x-api-key": "wk_not-a-real-key" },
    });
    expect(unknown.status).toBe(401);

    // An API key must never be able to mint or list keys.
    const withKey = await app.request("/api/v1/api-keys", {
      headers: { "x-api-key": apiToken },
    });
    expect(withKey.status).toBe(401);

    // The remote API now accepts a browser session for the PWA importer. The
    // 404 proves the session authenticated and only the import was missing.
    const withCookie = await app.request("/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111", {
      headers: { cookie },
    });
    expect(withCookie.status).toBe(404);
    expect(await withCookie.json()).toMatchObject({ error: { code: "VIDEO_IMPORT_NOT_FOUND" } });

    // A stale cookie must not shadow the API key on a remote request. The 404
    // proves authentication passed and only the import lookup failed.
    const staleCookie = await app.request(
      "/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111",
      { headers: { cookie: `${testConfig.SESSION_COOKIE_NAME}=stale`, "x-api-key": apiToken } },
    );
    expect(staleCookie.status).toBe(404);
  });

  test("revoking a key stops it immediately and is owner-scoped", async () => {
    const created = await createKey(cookie, "Throwaway");
    const body = await created.json() as { token: string; key: { id: string } };

    const otherRevoke = await app.request(`/api/v1/api-keys/${body.key.id}`, {
      method: "DELETE",
      headers: { cookie: otherCookie },
    });
    expect(otherRevoke.status).toBe(404);

    const revoked = await app.request(`/api/v1/api-keys/${body.key.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(revoked.status).toBe(204);

    const after = await app.request("/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111", {
      headers: { "x-api-key": body.token },
    });
    expect(after.status).toBe(401);

    const again = await app.request(`/api/v1/api-keys/${body.key.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(again.status).toBe(404);
  });

  test("an expired key is rejected", async () => {
    const created = await createKey(cookie, "Expired");
    const body = await created.json() as { token: string; key: { id: string } };
    const stored = keyRepository.keys.get(body.key.id);
    if (!stored) throw new Error("Expected the key to be stored.");
    keyRepository.keys.set(stored.id, { ...stored, expiresAt: new Date(Date.now() - 1_000) });

    const response = await app.request("/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111", {
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(response.status).toBe(401);
  });

  test("a key without the video_import scope is forbidden", async () => {
    const created = await createKey(cookie, "Scopeless");
    const body = await created.json() as { token: string; key: { id: string } };
    const stored = keyRepository.keys.get(body.key.id);
    if (!stored) throw new Error("Expected the key to be stored.");
    keyRepository.keys.set(stored.id, { ...stored, scopes: [] });

    const response = await app.request("/api/v1/remote/video-imports/11111111-1111-4111-8111-111111111111", {
      headers: { "x-api-key": body.token },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});

async function login(email: string): Promise<string> {
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie") ?? "";
}

async function createKey(cookieValue: string, name: string): Promise<Response> {
  return await app.request("/api/v1/api-keys", {
    method: "POST",
    headers: { cookie: cookieValue, "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

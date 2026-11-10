import { beforeAll, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type {
  DefaultWorkspace,
  PreferenceRepository,
  UserPreferences,
} from "../../src/modules/preferences/preference.repository";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

class FakePreferenceRepository {
  preferences: UserPreferences = {
    defaultWorkspace: "sessions",
    reviewDailyGoal: 60,
    reviewIntervalDays: 7,
    aiPromptMcpName: "lexicon",
    aiPromptUseMcp: true,
  };

  async get(): Promise<UserPreferences> {
    return this.preferences;
  }

  async update(
    _userId: string,
    input: {
      defaultWorkspace?: DefaultWorkspace | undefined;
      reviewDailyGoal?: number | undefined;
      reviewIntervalDays?: number | undefined;
      aiPromptMcpName?: string | null | undefined;
      aiPromptUseMcp?: boolean | undefined;
    },
  ): Promise<UserPreferences> {
    this.preferences = {
      ...this.preferences,
      ...(input.defaultWorkspace !== undefined ? { defaultWorkspace: input.defaultWorkspace } : {}),
      ...(input.reviewDailyGoal !== undefined ? { reviewDailyGoal: input.reviewDailyGoal } : {}),
      ...(input.reviewIntervalDays !== undefined ? { reviewIntervalDays: input.reviewIntervalDays } : {}),
      ...(input.aiPromptMcpName !== undefined ? { aiPromptMcpName: input.aiPromptMcpName?.trim() || null } : {}),
      ...(input.aiPromptUseMcp !== undefined ? { aiPromptUseMcp: input.aiPromptUseMcp } : {}),
    };
    return this.preferences;
  }
}

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const preferenceRepository = new FakePreferenceRepository();
const app = createApp({
  config: testConfig,
  authService,
  readiness: new StaticReadinessCheck(),
  preferenceRepository: preferenceRepository as unknown as PreferenceRepository,
});
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    passwordHash: await Bun.password.hash("correct horse battery staple"),
  });
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }),
  });
  cookie = response.headers.get("set-cookie") ?? "";
});

describe("preferences API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/me/preferences")).status).toBe(401);
  });

  test("accepts every workspace as a start page", async () => {
    for (const defaultWorkspace of ["sessions", "inbox", "terms", "review", "stats"] as const) {
      const response = await app.request("/api/v1/me/preferences", {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ defaultWorkspace }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ defaultWorkspace });
    }
  });

  test("rejects a start page outside the workspace list", async () => {
    const response = await app.request("/api/v1/me/preferences", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ defaultWorkspace: "moments" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  test("stores the review interval and rejects values outside 1–365 days", async () => {
    const saved = await app.request("/api/v1/me/preferences", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ reviewIntervalDays: 21 }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ reviewIntervalDays: 21 });

    for (const reviewIntervalDays of [0, 366]) {
      const response = await app.request("/api/v1/me/preferences", {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ reviewIntervalDays }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    }
  });

  test("stores the dictionary MCP name and whether prompts use it", async () => {
    const saved = await app.request("/api/v1/me/preferences", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ aiPromptMcpName: "  lexicon-remote  ", aiPromptUseMcp: false }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ aiPromptMcpName: "lexicon-remote", aiPromptUseMcp: false });

    const cleared = await app.request("/api/v1/me/preferences", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ aiPromptMcpName: null }),
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ aiPromptMcpName: null });
  });

  test("rejects a dictionary MCP name longer than 80 characters", async () => {
    const response = await app.request("/api/v1/me/preferences", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ aiPromptMcpName: "x".repeat(81) }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });
});

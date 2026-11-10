import { beforeAll, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { ExportDump, ExportRepository } from "../../src/modules/export/export.repository";
import { ExportService } from "../../src/modules/export/export.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

class FakeExportRepository implements ExportRepository {
  async dump(): Promise<ExportDump> {
    return {
      version: 1,
      exportedAt: new Date("2026-09-19T00:00:00.000Z").toISOString(),
      captureSessions: [],
      captures: [],
      terms: [],
      encounters: [],
      preferences: {
        defaultWorkspace: "sessions",
        reviewDailyGoal: 60,
        reviewIntervalDays: 7,
        aiPromptMcpName: "lexicon",
        aiPromptUseMcp: true,
      },
    };
  }
}

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const app = createApp({ config: testConfig, authService, readiness: new StaticReadinessCheck(), exportService: new ExportService(new FakeExportRepository()) });
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", passwordHash: await Bun.password.hash("correct horse battery staple") });
  const response = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }) });
  cookie = response.headers.get("set-cookie") ?? "";
});

describe("export API", () => {
  test("requires authentication", async () => {
    expect((await app.request("/api/v1/export")).status).toBe(401);
  });

  test("downloads the personal archive as a dated JSON file", async () => {
    const response = await app.request("/api/v1/export", { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("wordkeep-export-");
    const body = await response.json() as ExportDump;
    expect(body.version).toBe(1);
    expect(body.exportedAt).toBeTruthy();
    expect(body.captures).toEqual([]);
    expect(body.preferences).toEqual({
      defaultWorkspace: "sessions",
      reviewDailyGoal: 60,
      reviewIntervalDays: 7,
      aiPromptMcpName: "lexicon",
      aiPromptUseMcp: true,
    });
  });
});

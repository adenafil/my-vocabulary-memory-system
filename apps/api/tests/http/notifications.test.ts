import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import type { PushSubscriptionRecord } from "../../src/db/schema/notifications";
import { AuthService } from "../../src/modules/auth/auth.service";
import type { ReadinessCheck } from "../../src/modules/health/health.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type {
  NotificationRepository,
  NotificationSettings,
  NotificationSettingsChanges,
  NewPushSubscription,
} from "../../src/modules/notifications/notification.repository";
import { DEFAULT_NOTIFICATION_SETTINGS } from "../../src/modules/notifications/notification.repository";
import { NotificationService } from "../../src/modules/notifications/notification.service";
import type { PushSendResult, PushSender, PushTarget } from "../../src/modules/notifications/push-sender";
import type { ReviewService } from "../../src/modules/reviews/review.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { testConfig } from "../helpers/test-config";

class FakeNotificationRepository implements NotificationRepository {
  settings = new Map<string, NotificationSettings>();
  subscriptions = new Map<string, PushSubscriptionRecord>();

  async getSettings(userId: string): Promise<NotificationSettings> {
    return this.settings.get(userId) ?? { userId, ...DEFAULT_NOTIFICATION_SETTINGS };
  }
  async updateSettings(userId: string, changes: NotificationSettingsChanges): Promise<NotificationSettings> {
    const next = { ...(await this.getSettings(userId)), ...changes, userId };
    this.settings.set(userId, next);
    return next;
  }
  async listEnabledSettings(): Promise<NotificationSettings[]> {
    return [...this.settings.values()].filter((settings) => settings.enabled);
  }
  async claimDueSettings(userId: string, input: { now: Date; cutoff: Date }): Promise<NotificationSettings | null> {
    const settings = this.settings.get(userId);
    if (!settings?.enabled) return null;
    if (settings.lastAttemptAt && settings.lastAttemptAt > input.cutoff) return null;
    settings.lastAttemptAt = input.now;
    return { ...settings };
  }
  async markSent(userId: string, at: Date): Promise<void> {
    const settings = this.settings.get(userId);
    if (settings) settings.lastSentAt = at;
  }
  async listSubscriptions(userId: string, options: { enabledOnly?: boolean } = {}): Promise<PushSubscriptionRecord[]> {
    return [...this.subscriptions.values()].filter((subscription) =>
      subscription.userId === userId && (!options.enabledOnly || subscription.enabled));
  }
  async countSubscriptions(userId: string): Promise<number> {
    return (await this.listSubscriptions(userId)).length;
  }
  async upsertSubscription(input: NewPushSubscription): Promise<PushSubscriptionRecord> {
    const record: PushSubscriptionRecord = {
      ...input,
      endpoint: input.endpoint,
      label: input.label,
      userAgent: input.userAgent,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSuccessAt: null,
      lastFailureAt: null,
      failureCount: 0,
    };
    this.subscriptions.set(record.id, record);
    return record;
  }
  async deleteSubscription(userId: string, endpoint: string): Promise<void> {
    for (const [id, subscription] of this.subscriptions) {
      if (subscription.userId === userId && subscription.endpoint === endpoint) this.subscriptions.delete(id);
    }
  }
  async deleteSubscriptionById(id: string): Promise<void> {
    this.subscriptions.delete(id);
  }
  async markSubscriptionSuccess(id: string, at: Date): Promise<void> {
    const subscription = this.subscriptions.get(id);
    if (subscription) subscription.lastSuccessAt = at;
  }
  async markSubscriptionFailure(id: string, at: Date): Promise<void> {
    const subscription = this.subscriptions.get(id);
    if (subscription) subscription.lastFailureAt = at;
  }
  async recordDelivery(): Promise<boolean> {
    return true;
  }
  async servedTermIdsOn(): Promise<string[]> {
    return [];
  }
  async servedCountOn(): Promise<number> {
    return 0;
  }
}

class FakePushSender implements PushSender {
  readonly sent: PushTarget[] = [];
  result: PushSendResult = { ok: true, statusCode: 201 };
  async send(target: PushTarget): Promise<PushSendResult> {
    this.sent.push(target);
    return this.result;
  }
}

const authRepository = new FakeAuthRepository();
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const notificationRepository = new FakeNotificationRepository();
const pushSender = new FakePushSender();
const reviewService = {
  async next() {
    return { candidate: null, reason: "all_recent" as const };
  },
  async progress(goal: number, intervalDays: number) {
    return { today: 0, goal, intervalDays, eligible: 0, neverReviewed: 0, progressPercent: 0, goalMet: false };
  },
};
const notificationService = new NotificationService({
  repository: notificationRepository,
  reviewService: reviewService as unknown as Pick<ReviewService, "next" | "progress">,
  preferences: { get: async () => ({ defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7, aiPromptMcpName: "lexicon", aiPromptUseMcp: true }) },
  pushSender,
  vapidPublicKey: "vapid-public-key",
});
const app = createApp({
  config: testConfig,
  authService,
  notificationService,
  readiness: new StaticReadinessCheck() as ReadinessCheck,
  writeLog: () => {},
});

let cookie = "";
let userId = "";

beforeAll(async () => {
  userId = crypto.randomUUID();
  authRepository.users.set("owner", {
    id: userId,
    username: "owner",
    passwordHash: await Bun.password.hash("correct horse battery staple"),
  });
  const login = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }),
  });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  notificationRepository.settings.clear();
  notificationRepository.subscriptions.clear();
  pushSender.sent.length = 0;
  pushSender.result = { ok: true, statusCode: 201 };
});

describe("notification API", () => {
  test("requires a session for every endpoint", async () => {
    expect((await app.request("/api/v1/me/notifications")).status).toBe(401);
    expect((await app.request("/api/v1/me/notifications", { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await app.request("/api/v1/me/notifications/subscriptions", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await app.request("/api/v1/me/notifications/test", { method: "POST" })).status).toBe(401);
    expect((await app.request("/api/v1/me/notifications/pause", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
  });

  test("returns the quiet defaults without a settings row", async () => {
    const response = await app.request("/api/v1/me/notifications", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      supported: boolean; vapidPublicKey: string; settings: { enabled: boolean; intervalMinutes: number; quietHours: { start: number; end: number } | null; showImage: boolean };
    };
    expect(body.supported).toBeTrue();
    expect(body.vapidPublicKey).toBe("vapid-public-key");
    expect(body.settings.enabled).toBeFalse();
    expect(body.settings.intervalMinutes).toBe(5);
    expect(body.settings.quietHours).toEqual({ start: 1_380, end: 360 });
    expect(body.settings.showImage).toBeTrue();
  });

  test("accepts scheduling changes and rejects invalid windows", async () => {
    await notificationRepository.upsertSubscription({
      id: crypto.randomUUID(),
      userId,
      endpoint: "https://push.example/schedule-device",
      p256dh: "p256dh-key",
      auth: "auth-key",
      label: "Android Chrome",
      userAgent: "test",
    });
    const patch = (body: unknown) => app.request("/api/v1/me/notifications", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    expect((await patch({ intervalMinutes: 0 })).status).toBe(400);
    expect((await patch({ intervalMinutes: 1 })).status).toBe(200);
    expect((await patch({ quietHours: { start: 600, end: 600 } })).status).toBe(400);
    expect((await patch({ intervalMinutes: 15, quietHours: null, showImage: false })).status).toBe(200);
    const state = await (await patch({ enabled: true })).json() as { settings: { enabled: boolean; intervalMinutes: number; quietHours: { start: number; end: number } | null }; status: { state: string } };
    expect(state.settings.enabled).toBeTrue();
    expect(state.settings.intervalMinutes).toBe(15);
    expect(state.settings.quietHours).toBeNull();
    expect(state.status.state).toBe("resting");
  });

  test("registers, tests, and removes a device subscription", async () => {
    const subscription = {
      endpoint: "https://push.example/device-1",
      keys: { p256dh: "p256dh-key", auth: "auth-key" },
      label: "Android Chrome",
    };
    const created = await app.request("/api/v1/me/notifications/subscriptions", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "user-agent": "Mozilla/5.0 (Linux; Android 15)" },
      body: JSON.stringify(subscription),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { subscription: { label: string; enabled: boolean } };
    expect(createdBody.subscription.label).toBe("Android Chrome");
    expect(createdBody.subscription.enabled).toBeTrue();

    const testResponse = await app.request("/api/v1/me/notifications/test", { method: "POST", headers: { cookie } });
    expect(testResponse.status).toBe(200);
    expect(pushSender.sent).toHaveLength(1);

    const removed = await app.request("/api/v1/me/notifications/subscriptions", {
      method: "DELETE",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    expect(removed.status).toBe(204);
    expect(await notificationRepository.listSubscriptions(userId)).toHaveLength(0);
  });

  test("rejects a test card when no device is registered", async () => {
    const response = await app.request("/api/v1/me/notifications/test", { method: "POST", headers: { cookie } });
    expect(response.status).toBe(409);
  });

  test("pauses and resumes without disabling the master switch", async () => {
    await notificationRepository.updateSettings(userId, { enabled: true });
    await notificationRepository.upsertSubscription({
      id: crypto.randomUUID(),
      userId,
      endpoint: "https://push.example/pause-device",
      p256dh: "p256dh-key",
      auth: "auth-key",
      label: "Android Chrome",
      userAgent: "test",
    });
    const until = new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString();
    const paused = await app.request("/api/v1/me/notifications/pause", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ until }),
    });
    expect(paused.status).toBe(200);
    const pausedBody = await paused.json() as { settings: { enabled: boolean }; status: { state: string } };
    expect(pausedBody.settings.enabled).toBeTrue();
    expect(pausedBody.status.state).toBe("paused");

    const resumed = await app.request("/api/v1/me/notifications/pause", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ until: null }),
    });
    expect((await resumed.json() as { settings: { pausedUntil: string | null } }).settings.pausedUntil).toBeNull();
  });

  test("rejects an insecure push endpoint", async () => {
    const response = await app.request("/api/v1/me/notifications/subscriptions", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ endpoint: "http://push.example/device", keys: { p256dh: "a", auth: "b" } }),
    });
    expect(response.status).toBe(400);
  });
});

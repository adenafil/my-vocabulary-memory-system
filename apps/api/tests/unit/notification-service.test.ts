import { beforeEach, describe, expect, test } from "bun:test";
import type {
  NewNotificationDelivery,
  PushSubscriptionRecord,
} from "../../src/db/schema/notifications";
import type {
  NotificationRepository,
  NotificationSettings,
  NotificationSettingsChanges,
  NewPushSubscription,
} from "../../src/modules/notifications/notification.repository";
import { DEFAULT_NOTIFICATION_SETTINGS } from "../../src/modules/notifications/notification.repository";
import {
  buildReviewCardPayload,
  isQuietAt,
  NotificationService,
  quietEndAt,
  wibMinutes,
} from "../../src/modules/notifications/notification.service";
import type { PushSendResult, PushSender, PushTarget } from "../../src/modules/notifications/push-sender";
import type { ReviewService } from "../../src/modules/reviews/review.service";

type Candidate = NonNullable<Awaited<ReturnType<ReviewService["next"]>>["candidate"]>;

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    term: { id: "term-1", canonicalForm: "run into", partOfSpeech: "verb", generalNote: null },
    encounter: {
      id: "encounter-1",
      surfaceForm: "ran into",
      meaningInContext: "bertemu tanpa sengaja",
      recognition: "uncertain",
      note: null,
      createdAt: new Date("2026-10-01T03:00:00.000Z"),
      threadItem: null,
      frameId: null,
      capture: {
        id: "capture-1",
        status: "curated",
        kind: "image",
        textContent: null,
        contextText: "I ran into an old friend.",
        translation: null,
        sourceType: "book",
        sourceTitle: "Norwegian Wood",
        sourceDetail: "Chapter 2",
        sourceUrl: null,
        subtitleStartMs: null,
        subtitleEndMs: null,
        uploadedAt: new Date("2026-10-01T03:00:00.000Z"),
        imageUrl: "https://cdn.example/image.webp?signature=def",
        frames: [],
      },
    },
    otherEncounters: [],
    ...overrides,
  };
}

class FakeNotificationRepository implements NotificationRepository {
  settings = new Map<string, NotificationSettings>();
  subscriptions = new Map<string, PushSubscriptionRecord>();
  deliveries: NewNotificationDelivery[] = [];

  seedSettings(userId: string, changes: Partial<NotificationSettings> = {}): NotificationSettings {
    const settings: NotificationSettings = { userId, ...DEFAULT_NOTIFICATION_SETTINGS, ...changes };
    this.settings.set(userId, settings);
    return settings;
  }

  async getSettings(userId: string): Promise<NotificationSettings> {
    return this.settings.get(userId) ?? { userId, ...DEFAULT_NOTIFICATION_SETTINGS };
  }

  async updateSettings(userId: string, changes: NotificationSettingsChanges): Promise<NotificationSettings> {
    const current = await this.getSettings(userId);
    const next: NotificationSettings = { ...current, ...changes, userId };
    this.settings.set(userId, next);
    return next;
  }

  async listEnabledSettings(): Promise<NotificationSettings[]> {
    return [...this.settings.values()].filter((settings) => settings.enabled);
  }

  async claimDueSettings(userId: string, input: { now: Date; cutoff: Date }): Promise<NotificationSettings | null> {
    const settings = this.settings.get(userId);
    if (!settings || !settings.enabled) return null;
    if (settings.lastAttemptAt && settings.lastAttemptAt.getTime() > input.cutoff.getTime()) return null;
    if (settings.pausedUntil && settings.pausedUntil.getTime() > input.now.getTime()) return null;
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
    const existing = [...this.subscriptions.values()].find((subscription) => subscription.endpoint === input.endpoint);
    const record: PushSubscriptionRecord = {
      ...input,
      endpoint: input.endpoint,
      label: input.label,
      userAgent: input.userAgent,
      enabled: true,
      createdAt: existing?.createdAt ?? new Date(),
      updatedAt: new Date(),
      lastSuccessAt: existing?.lastSuccessAt ?? null,
      lastFailureAt: existing?.lastFailureAt ?? null,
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
    if (subscription) {
      subscription.lastSuccessAt = at;
      subscription.failureCount = 0;
    }
  }

  async markSubscriptionFailure(id: string, at: Date): Promise<void> {
    const subscription = this.subscriptions.get(id);
    if (subscription) {
      subscription.lastFailureAt = at;
      subscription.failureCount += 1;
    }
  }

  async recordDelivery(input: NewNotificationDelivery): Promise<boolean> {
    const duplicate = this.deliveries.some((delivery) =>
      delivery.userId === input.userId && delivery.sentOn === input.sentOn && delivery.termId === input.termId);
    if (duplicate) return false;
    this.deliveries.push(input);
    return true;
  }

  async servedTermIdsOn(userId: string, sentOn: string): Promise<string[]> {
    return this.deliveries
      .filter((delivery) => delivery.userId === userId && delivery.sentOn === sentOn)
      .map((delivery) => delivery.termId);
  }

  async servedCountOn(userId: string, sentOn: string): Promise<number> {
    return (await this.servedTermIdsOn(userId, sentOn)).length;
  }

  seedSubscription(userId: string, endpoint = "https://push.example/one"): PushSubscriptionRecord {
    const record: PushSubscriptionRecord = {
      id: crypto.randomUUID(),
      userId,
      endpoint,
      p256dh: "p256dh-key",
      auth: "auth-key",
      label: "Android Chrome",
      userAgent: "test",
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
}

class FakeReviewService {
  current: Candidate | null = candidate();
  reason: string | null = null;
  readonly excluded: string[][] = [];

  async next(input: { excludedTermIds?: string[] } = {}) {
    this.excluded.push(input.excludedTermIds ?? []);
    return { candidate: this.current, reason: this.current ? null : this.reason };
  }

  async progress(goal: number, intervalDays: number) {
    return { today: 0, goal, intervalDays, eligible: 1, neverReviewed: 1, progressPercent: 0, goalMet: false };
  }
}

class FakePushSender implements PushSender {
  readonly sent: Array<{ target: PushTarget; payload: string }> = [];
  result: PushSendResult = { ok: true, statusCode: 201 };

  async send(target: PushTarget, payload: string): Promise<PushSendResult> {
    this.sent.push({ target, payload });
    return this.result;
  }
}

const userId = "user-1";

function serviceFixture(nowValue: Date) {
  const repository = new FakeNotificationRepository();
  const reviews = new FakeReviewService();
  const sender = new FakePushSender();
  const service = new NotificationService({
    repository,
    reviewService: reviews as unknown as Pick<ReviewService, "next" | "progress">,
    preferences: { get: async () => ({ defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7 }) },
    pushSender: sender,
    vapidPublicKey: "vapid-public-key",
    now: () => nowValue,
  });
  return { repository, reviews, sender, service };
}

beforeEach(() => {
  // Each test builds its own fixture; this hook documents the isolation.
});

describe("WIB quiet hours", () => {
  test("wraps across midnight and reports the next morning", () => {
    const quiet = { start: 1_380, end: 360 };
    const evening = new Date("2026-10-20T16:30:00.000Z"); // 23:30 WIB
    const morning = new Date("2026-10-20T22:30:00.000Z"); // 05:30 WIB next day
    const midday = new Date("2026-10-20T05:00:00.000Z"); // 12:00 WIB

    expect(wibMinutes(evening)).toBe(1_410);
    expect(isQuietAt(evening, quiet)).toBeTrue();
    expect(isQuietAt(morning, quiet)).toBeTrue();
    expect(isQuietAt(midday, quiet)).toBeFalse();
    expect(quietEndAt(evening, quiet).toISOString()).toBe("2026-10-20T23:00:00.000Z");
  });

  test("supports a same-day quiet window", () => {
    const quiet = { start: 780, end: 840 };
    expect(isQuietAt(new Date("2026-10-20T06:00:00.000Z"), quiet)).toBeTrue(); // 13:00 WIB
    expect(isQuietAt(new Date("2026-10-20T07:00:00.000Z"), quiet)).toBeFalse(); // 14:00 WIB
  });
});

describe("review card payload", () => {
  test("carries the term, source, context, meaning, image, and quick-sheet URL", () => {
    const payload = buildReviewCardPayload({
      candidate: candidate(),
      settings: { userId, ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true },
      deliveryId: "delivery-1",
      sentOn: "2026-10-20",
    });
    expect(payload.title).toBe("run into · verb");
    expect(payload.body).toContain("Norwegian Wood");
    expect(payload.body).toContain("I ran into an old friend.");
    expect(payload.meaning).toBe("bertemu tanpa sengaja");
    expect(payload.image).toContain("image.webp");
    expect(payload.image).not.toContain("thumb.webp");
    expect(payload.url).toBe("/review/quick/term-1/encounter-1");
    expect(payload.vague).toBeFalse();
  });

  test("uses the frame the encounter came from for the image and context", () => {
    const base = candidate();
    const payload = buildReviewCardPayload({
      candidate: candidate({
        encounter: {
          ...base.encounter,
          frameId: "frame-2",
          capture: {
            ...base.encounter.capture,
            frames: [
              {
                id: "frame-1",
                isPrimary: true,
                sourceCaptureId: "capture-1",
                imageUrl: "https://cdn.example/primary.webp",
                mimeType: "image/webp",
                width: 100,
                height: 50,
                subtitleStartMs: 0,
                subtitleEndMs: 1_000,
                contextText: "The primary frame line.",
                sourceUrl: null,
              },
              {
                id: "frame-2",
                isPrimary: false,
                sourceCaptureId: "source-2",
                imageUrl: "https://cdn.example/second.webp",
                mimeType: "image/webp",
                width: 100,
                height: 50,
                subtitleStartMs: 1_000,
                subtitleEndMs: 2_000,
                contextText: "The line with ran into it.",
                sourceUrl: null,
              },
            ],
          },
        },
      }),
      settings: { userId, ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true },
      deliveryId: "delivery-1",
      sentOn: "2026-10-20",
    });

    expect(payload.body).toContain("The line with ran into it.");
    expect(payload.body).not.toContain("The primary frame line.");
    expect(payload.image).toBe("https://cdn.example/second.webp");
  });

  test("renders meaning as plain text for the lock screen", () => {
    const base = candidate();
    const payload = buildReviewCardPayload({
      candidate: candidate({ encounter: { ...base.encounter, meaningInContext: "**Makna:**\n1. Harfiah\n2. Kiasan" } }),
      settings: { userId, ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true },
      deliveryId: "delivery-1",
      sentOn: "2026-10-20",
    });
    expect(payload.meaning).toBe("Makna: Harfiah Kiasan");
  });

  test("renders markdown context as plain text in the body", () => {
    const base = candidate();
    const payload = buildReviewCardPayload({
      candidate: candidate({
        encounter: {
          ...base.encounter,
          capture: { ...base.encounter.capture, contextText: "**Note:**\n- first line\n- second line" },
        },
      }),
      settings: { userId, ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true },
      deliveryId: "delivery-1",
      sentOn: "2026-10-20",
    });
    expect(payload.body).toContain("Note: first line second line");
    expect(payload.body).not.toContain("**");
  });

  test("vague mode hides the term, context, and image", () => {
    const payload = buildReviewCardPayload({
      candidate: candidate(),
      settings: { userId, ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true, vagueNotifications: true },
      deliveryId: "delivery-1",
      sentOn: "2026-10-20",
    });
    expect(payload.title).toBe("Wordkeep");
    expect(payload.body).toBe("A word from your archive is waiting.");
    expect(payload.image).toBeNull();
    expect(payload.vague).toBeTrue();
  });
});

describe("NotificationService.tick", () => {
  test("claims a due slot, sends one card, and records the daily delivery", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z"); // 10:00 WIB
    const { repository, sender, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true, intervalMinutes: 5 });
    repository.seedSubscription(userId);

    const result = await service.tick();

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0, skipped: 0 });
    expect(sender.sent).toHaveLength(1);
    expect(JSON.parse(sender.sent[0]!.payload).termId).toBe("term-1");
    expect(repository.deliveries).toHaveLength(1);
    expect(repository.deliveries[0]!.sentOn).toBe("2026-10-20");
    expect(repository.settings.get(userId)?.lastSentAt?.toISOString()).toBe(now.toISOString());
  });

  test("does not send again before the per-user interval elapses", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, sender, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true, intervalMinutes: 5, lastAttemptAt: new Date(now.getTime() - 60_000) });
    repository.seedSubscription(userId);

    const result = await service.tick();

    expect(result.claimed).toBe(0);
    expect(sender.sent).toHaveLength(0);
  });

  test("excludes terms already served today only after the interval", async () => {
    const first = new Date("2026-10-20T03:00:00.000Z");
    const repository = new FakeNotificationRepository();
    const reviews = new FakeReviewService();
    const sender = new FakePushSender();
    let now = first;
    const service = new NotificationService({
      repository,
      reviewService: reviews as unknown as Pick<ReviewService, "next" | "progress">,
      preferences: { get: async () => ({ defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7 }) },
      pushSender: sender,
      vapidPublicKey: "vapid-public-key",
      now: () => now,
    });
    repository.seedSettings(userId, { enabled: true, intervalMinutes: 5 });
    repository.seedSubscription(userId);

    await service.tick();
    now = new Date(first.getTime() + 5 * 60_000);
    await service.tick();

    expect(reviews.excluded[0]).toEqual([]);
    expect(reviews.excluded[1]).toEqual(["term-1"]);
    expect(sender.sent).toHaveLength(2);
  });

  test("skips quietly during quiet hours", async () => {
    const now = new Date("2026-10-20T16:30:00.000Z"); // 23:30 WIB
    const { repository, sender, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true });
    repository.seedSubscription(userId);

    const result = await service.tick();

    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, skipped: 1 });
    expect(sender.sent).toHaveLength(0);
  });

  test("skips while paused", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, sender, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true, pausedUntil: new Date(now.getTime() + 60_000) });
    repository.seedSubscription(userId);

    expect((await service.tick()).skipped).toBe(1);
    expect(sender.sent).toHaveLength(0);
  });

  test("stops quietly when review asks for the rest of the day", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, reviews, sender, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true });
    repository.seedSubscription(userId);
    reviews.current = null;
    reviews.reason = "all_seen";

    const result = await service.tick();

    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
    expect(sender.sent).toHaveLength(0);
    expect(repository.deliveries).toHaveLength(0);
  });

  test("drops a subscription the push service reports as gone", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, sender, service } = serviceFixture(now);
    const subscription = repository.seedSubscription(userId);
    repository.seedSettings(userId, { enabled: true });
    sender.result = { ok: false, statusCode: 410, error: new Error("gone") };

    const result = await service.tick();

    expect(result.failed).toBe(1);
    expect(repository.subscriptions.has(subscription.id)).toBeFalse();
  });
});

describe("NotificationService state", () => {
  test("reports caught up today after the daily queue is served", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, reviews, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true });
    repository.seedSubscription(userId);
    await repository.recordDelivery({ id: "delivery-1", userId, termId: "term-1", encounterId: "encounter-1", sentAt: now, sentOn: "2026-10-20" });
    reviews.current = null;
    reviews.reason = "all_seen";

    const state = await service.getState(userId);

    expect(state.status.state).toBe("caught_up_today");
    expect(state.status.servedToday).toBe(1);
    expect(state.settings.reviewIntervalDays).toBe(7);
  });

  test("reports resting when every term is in cooldown", async () => {
    const now = new Date("2026-10-20T03:00:00.000Z");
    const { repository, reviews, service } = serviceFixture(now);
    repository.seedSettings(userId, { enabled: true });
    repository.seedSubscription(userId);
    reviews.current = null;
    reviews.reason = "all_recent";

    const state = await service.getState(userId);

    expect(state.status.state).toBe("resting");
  });
});

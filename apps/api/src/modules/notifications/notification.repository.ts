import { and, desc, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  notificationDeliveries,
  notificationSettings,
  pushSubscriptions,
  type NewNotificationDelivery,
  type NotificationSettingsRecord,
  type PushSubscriptionRecord,
} from "../../db/schema";

export type NotificationSettings = {
  userId: string;
  enabled: boolean;
  intervalMinutes: number;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
  showImage: boolean;
  vagueNotifications: boolean;
  pausedUntil: Date | null;
  lastAttemptAt: Date | null;
  lastSentAt: Date | null;
};

export const DEFAULT_NOTIFICATION_SETTINGS = {
  enabled: false,
  intervalMinutes: 5,
  quietHoursStart: 1_380,
  quietHoursEnd: 360,
  showImage: true,
  vagueNotifications: false,
  pausedUntil: null,
  lastAttemptAt: null,
  lastSentAt: null,
} as const;

export type NotificationSettingsChanges = Partial<Omit<NotificationSettings, "userId">>;

export type NewPushSubscription = {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string | null;
  userAgent: string | null;
};

export interface NotificationRepository {
  getSettings(userId: string): Promise<NotificationSettings>;
  updateSettings(userId: string, changes: NotificationSettingsChanges): Promise<NotificationSettings>;
  listEnabledSettings(): Promise<NotificationSettings[]>;
  claimDueSettings(userId: string, input: { now: Date; cutoff: Date }): Promise<NotificationSettings | null>;
  markSent(userId: string, at: Date): Promise<void>;

  listSubscriptions(userId: string, options?: { enabledOnly?: boolean }): Promise<PushSubscriptionRecord[]>;
  countSubscriptions(userId: string): Promise<number>;
  upsertSubscription(input: NewPushSubscription): Promise<PushSubscriptionRecord>;
  deleteSubscription(userId: string, endpoint: string): Promise<void>;
  deleteSubscriptionById(id: string): Promise<void>;
  markSubscriptionSuccess(id: string, at: Date): Promise<void>;
  markSubscriptionFailure(id: string, at: Date): Promise<void>;

  recordDelivery(input: NewNotificationDelivery): Promise<boolean>;
  servedTermIdsOn(userId: string, sentOn: string): Promise<string[]>;
  servedCountOn(userId: string, sentOn: string): Promise<number>;
}

function mapSettings(row: NotificationSettingsRecord): NotificationSettings {
  return {
    userId: row.userId,
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    quietHoursStart: row.quietHoursStart,
    quietHoursEnd: row.quietHoursEnd,
    showImage: row.showImage,
    vagueNotifications: row.vagueNotifications,
    pausedUntil: row.pausedUntil,
    lastAttemptAt: row.lastAttemptAt,
    lastSentAt: row.lastSentAt,
  };
}

export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Database) {}

  async getSettings(userId: string): Promise<NotificationSettings> {
    const [row] = await this.db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.userId, userId))
      .limit(1);
    return row ? mapSettings(row) : { userId, ...DEFAULT_NOTIFICATION_SETTINGS };
  }

  async updateSettings(userId: string, changes: NotificationSettingsChanges): Promise<NotificationSettings> {
    const [row] = await this.db
      .insert(notificationSettings)
      .values({ userId, ...changes, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: notificationSettings.userId,
        set: { ...changes, updatedAt: new Date() },
      })
      .returning();
    if (!row) throw new Error("Notification settings update did not return the saved row.");
    return mapSettings(row);
  }

  async listEnabledSettings(): Promise<NotificationSettings[]> {
    const rows = await this.db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.enabled, true));
    return rows.map(mapSettings);
  }

  /**
   * Atomically reserves this user's next send slot. The update doubles as the
   * lock: two API instances racing for the same slot can only have one winner.
   */
  async claimDueSettings(userId: string, input: { now: Date; cutoff: Date }): Promise<NotificationSettings | null> {
    const [row] = await this.db
      .update(notificationSettings)
      .set({ lastAttemptAt: input.now, updatedAt: input.now })
      .where(and(
        eq(notificationSettings.userId, userId),
        eq(notificationSettings.enabled, true),
        or(
          isNull(notificationSettings.lastAttemptAt),
          lte(notificationSettings.lastAttemptAt, input.cutoff),
        ),
        or(
          isNull(notificationSettings.pausedUntil),
          lte(notificationSettings.pausedUntil, input.now),
        ),
      ))
      .returning();
    return row ? mapSettings(row) : null;
  }

  async markSent(userId: string, at: Date): Promise<void> {
    await this.db
      .update(notificationSettings)
      .set({ lastSentAt: at, updatedAt: at })
      .where(eq(notificationSettings.userId, userId));
  }

  async listSubscriptions(userId: string, options: { enabledOnly?: boolean } = {}): Promise<PushSubscriptionRecord[]> {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(and(
        eq(pushSubscriptions.userId, userId),
        ...(options.enabledOnly ? [eq(pushSubscriptions.enabled, true)] : []),
      ))
      .orderBy(desc(pushSubscriptions.createdAt), desc(pushSubscriptions.id));
  }

  async countSubscriptions(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    return row?.count ?? 0;
  }

  async upsertSubscription(input: NewPushSubscription): Promise<PushSubscriptionRecord> {
    const now = new Date();
    const [row] = await this.db
      .insert(pushSubscriptions)
      .values({
        id: input.id,
        userId: input.userId,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        label: input.label,
        userAgent: input.userAgent,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: input.userId,
          p256dh: input.p256dh,
          auth: input.auth,
          label: input.label,
          userAgent: input.userAgent,
          enabled: true,
          failureCount: 0,
          updatedAt: now,
        },
      })
      .returning();
    if (!row) throw new Error("Push subscription upsert did not return the saved row.");
    return row;
  }

  async deleteSubscription(userId: string, endpoint: string): Promise<void> {
    await this.db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  }

  async deleteSubscriptionById(id: string): Promise<void> {
    await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
  }

  async markSubscriptionSuccess(id: string, at: Date): Promise<void> {
    await this.db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: at, failureCount: 0, updatedAt: at })
      .where(eq(pushSubscriptions.id, id));
  }

  async markSubscriptionFailure(id: string, at: Date): Promise<void> {
    await this.db
      .update(pushSubscriptions)
      .set({
        lastFailureAt: at,
        failureCount: sql`${pushSubscriptions.failureCount} + 1`,
        updatedAt: at,
      })
      .where(eq(pushSubscriptions.id, id));
  }

  async recordDelivery(input: NewNotificationDelivery): Promise<boolean> {
    const rows = await this.db
      .insert(notificationDeliveries)
      .values(input)
      .onConflictDoNothing()
      .returning({ id: notificationDeliveries.id });
    return rows.length > 0;
  }

  async servedTermIdsOn(userId: string, sentOn: string): Promise<string[]> {
    const rows = await this.db
      .select({ termId: notificationDeliveries.termId })
      .from(notificationDeliveries)
      .where(and(
        eq(notificationDeliveries.userId, userId),
        eq(notificationDeliveries.sentOn, sentOn),
      ));
    return rows.map((row) => row.termId);
  }

  async servedCountOn(userId: string, sentOn: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(notificationDeliveries)
      .where(and(
        eq(notificationDeliveries.userId, userId),
        eq(notificationDeliveries.sentOn, sentOn),
      ));
    return row?.count ?? 0;
  }
}

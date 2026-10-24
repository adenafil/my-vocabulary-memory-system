import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { encounters } from "./encounters";
import { terms } from "./terms";
import { users } from "./users";

/**
 * One ambient-review configuration per owner. A missing row is equivalent to
 * the defaults below, so enabling notifications never requires a backfill.
 */
export const notificationSettings = pgTable(
  "notification_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    intervalMinutes: integer("interval_minutes").notNull().default(5),
    /** Minutes since midnight WIB. `null` on both ends disables quiet hours. */
    quietHoursStart: integer("quiet_hours_start").default(1_380),
    quietHoursEnd: integer("quiet_hours_end").default(360),
    showImage: boolean("show_image").notNull().default(true),
    vagueNotifications: boolean("vague_notifications").notNull().default(false),
    pausedUntil: timestamp("paused_until", { withTimezone: true }),
    /** The last scheduler claim, successful or not. Gates retries without hiding a successful send. */
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("notification_settings_interval_check", sql`${table.intervalMinutes} between 1 and 60`),
    check(
      "notification_settings_quiet_hours_check",
      sql`(${table.quietHoursStart} is null and ${table.quietHoursEnd} is null) or (
        ${table.quietHoursStart} between 0 and 1439
        and ${table.quietHoursEnd} between 0 and 1439
        and ${table.quietHoursStart} <> ${table.quietHoursEnd}
      )`,
    ),
  ],
);

/** One Web Push registration per browser profile. The endpoint is a capability URL. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    label: text("label"),
    userAgent: text("user_agent"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
    index("push_subscriptions_user_id_idx").on(table.userId),
  ],
);

/**
 * A card actually sent for a WIB day. Used to give each term one appearance
 * per daily review session and to show today's served count in the panel.
 */
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
    encounterId: uuid("encounter_id").references(() => encounters.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    /** WIB calendar date (`YYYY-MM-DD`), stored so the daily session is a plain index lookup. */
    sentOn: text("sent_on").notNull(),
  },
  (table) => [
    uniqueIndex("notification_deliveries_user_day_term_unique").on(table.userId, table.sentOn, table.termId),
    index("notification_deliveries_user_day_idx").on(table.userId, table.sentOn),
    index("notification_deliveries_user_sent_at_idx").on(table.userId, table.sentAt),
  ],
);

export type NotificationSettingsRecord = typeof notificationSettings.$inferSelect;
export type PushSubscriptionRecord = typeof pushSubscriptions.$inferSelect;
export type NotificationDeliveryRecord = typeof notificationDeliveries.$inferSelect;
export type NewNotificationDelivery = typeof notificationDeliveries.$inferInsert;

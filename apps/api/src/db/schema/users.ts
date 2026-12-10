import { sql } from "drizzle-orm";
import { check, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const defaultWorkspaceValues = ["sessions", "inbox", "terms", "review", "stats"] as const;
export const defaultWorkspaceEnum = pgEnum("default_workspace", defaultWorkspaceValues);

/** The standing daily review target. Starts at the pace that outruns a fresh collection's inflow. */
export const DEFAULT_REVIEW_DAILY_GOAL = 60;
export const REVIEW_DAILY_GOAL_MIN = 10;
export const REVIEW_DAILY_GOAL_MAX = 300;

/** How long a saved review rests its term before it can enter the queue again. */
export const DEFAULT_REVIEW_INTERVAL_DAYS = 7;
export const REVIEW_INTERVAL_DAYS_MIN = 1;
export const REVIEW_INTERVAL_DAYS_MAX = 365;

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    username: text("username").notNull(),
    /** The sign-in identity. Nullable only for rows created before email auth. */
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    defaultWorkspace: defaultWorkspaceEnum("default_workspace").notNull().default("sessions"),
    reviewDailyGoal: integer("review_daily_goal").notNull().default(DEFAULT_REVIEW_DAILY_GOAL),
    reviewIntervalDays: integer("review_interval_days").notNull().default(DEFAULT_REVIEW_INTERVAL_DAYS),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_username_unique").on(table.username),
    uniqueIndex("users_email_unique").on(table.email),
    // Literal bounds keep the generated migration valid; Drizzle treats
    // interpolated numbers as bind parameters in DDL.
    check(
      "users_review_interval_days_check",
      sql`${table.reviewIntervalDays} between 1 and 365`,
    ),
  ],
);

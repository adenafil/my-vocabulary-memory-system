import { integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const defaultWorkspaceValues = ["sessions", "inbox", "terms", "review", "stats"] as const;
export const defaultWorkspaceEnum = pgEnum("default_workspace", defaultWorkspaceValues);

/** The standing daily review target. Starts at the pace that outruns a fresh collection's inflow. */
export const DEFAULT_REVIEW_DAILY_GOAL = 60;
export const REVIEW_DAILY_GOAL_MIN = 10;
export const REVIEW_DAILY_GOAL_MAX = 300;

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    defaultWorkspace: defaultWorkspaceEnum("default_workspace").notNull().default("sessions"),
    reviewDailyGoal: integer("review_daily_goal").notNull().default(DEFAULT_REVIEW_DAILY_GOAL),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_username_unique").on(table.username)],
);

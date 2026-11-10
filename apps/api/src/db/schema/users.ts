import { sql } from "drizzle-orm";
import { boolean, check, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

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

/** The optional dictionary MCP server named in copied AI prompts. */
export const DEFAULT_AI_PROMPT_MCP_NAME = "lexicon";
export const AI_PROMPT_MCP_NAME_MAX = 80;
export const DEFAULT_AI_PROMPT_USE_MCP = true;

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    defaultWorkspace: defaultWorkspaceEnum("default_workspace").notNull().default("sessions"),
    reviewDailyGoal: integer("review_daily_goal").notNull().default(DEFAULT_REVIEW_DAILY_GOAL),
    reviewIntervalDays: integer("review_interval_days").notNull().default(DEFAULT_REVIEW_INTERVAL_DAYS),
    aiPromptMcpName: text("ai_prompt_mcp_name").default(DEFAULT_AI_PROMPT_MCP_NAME),
    aiPromptUseMcp: boolean("ai_prompt_use_mcp").notNull().default(DEFAULT_AI_PROMPT_USE_MCP),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_username_unique").on(table.username),
    // Literal bounds keep the generated migration valid; Drizzle treats
    // interpolated numbers as bind parameters in DDL.
    check(
      "users_review_interval_days_check",
      sql`${table.reviewIntervalDays} between 1 and 365`,
    ),
    check(
      "users_ai_prompt_mcp_name_length_check",
      sql`${table.aiPromptMcpName} is null or char_length(${table.aiPromptMcpName}) <= 80`,
    ),
  ],
);

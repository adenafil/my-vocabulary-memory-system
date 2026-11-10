import { eq } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  DEFAULT_AI_PROMPT_USE_MCP,
  DEFAULT_REVIEW_DAILY_GOAL,
  DEFAULT_REVIEW_INTERVAL_DAYS,
  users,
  type defaultWorkspaceValues,
} from "../../db/schema";

export type DefaultWorkspace = (typeof defaultWorkspaceValues)[number];

export type UserPreferences = {
  defaultWorkspace: DefaultWorkspace;
  reviewDailyGoal: number;
  reviewIntervalDays: number;
  aiPromptMcpName: string | null;
  aiPromptUseMcp: boolean;
};

export class PreferenceRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<UserPreferences> {
    const [record] = await this.db
      .select({
        defaultWorkspace: users.defaultWorkspace,
        reviewDailyGoal: users.reviewDailyGoal,
        reviewIntervalDays: users.reviewIntervalDays,
        aiPromptMcpName: users.aiPromptMcpName,
        aiPromptUseMcp: users.aiPromptUseMcp,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return {
      defaultWorkspace: record?.defaultWorkspace ?? "sessions",
      reviewDailyGoal: record?.reviewDailyGoal ?? DEFAULT_REVIEW_DAILY_GOAL,
      reviewIntervalDays: record?.reviewIntervalDays ?? DEFAULT_REVIEW_INTERVAL_DAYS,
      aiPromptMcpName: record?.aiPromptMcpName ?? null,
      aiPromptUseMcp: record?.aiPromptUseMcp ?? DEFAULT_AI_PROMPT_USE_MCP,
    };
  }

  async update(userId: string, input: {
    defaultWorkspace?: DefaultWorkspace | undefined;
    reviewDailyGoal?: number | undefined;
    reviewIntervalDays?: number | undefined;
    aiPromptMcpName?: string | null | undefined;
    aiPromptUseMcp?: boolean | undefined;
  }): Promise<UserPreferences> {
    const changes = {
      ...(input.defaultWorkspace !== undefined ? { defaultWorkspace: input.defaultWorkspace } : {}),
      ...(input.reviewDailyGoal !== undefined ? { reviewDailyGoal: input.reviewDailyGoal } : {}),
      ...(input.reviewIntervalDays !== undefined ? { reviewIntervalDays: input.reviewIntervalDays } : {}),
      ...(input.aiPromptMcpName !== undefined ? { aiPromptMcpName: input.aiPromptMcpName?.trim() || null } : {}),
      ...(input.aiPromptUseMcp !== undefined ? { aiPromptUseMcp: input.aiPromptUseMcp } : {}),
    };
    if (Object.keys(changes).length > 0) {
      await this.db.update(users).set({ ...changes, updatedAt: new Date() }).where(eq(users.id, userId));
    }
    return this.get(userId);
  }
}

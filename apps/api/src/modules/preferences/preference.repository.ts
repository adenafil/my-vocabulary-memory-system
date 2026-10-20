import { eq } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  DEFAULT_REVIEW_DAILY_GOAL,
  users,
  type defaultWorkspaceValues,
} from "../../db/schema";

export type DefaultWorkspace = (typeof defaultWorkspaceValues)[number];

export type UserPreferences = {
  defaultWorkspace: DefaultWorkspace;
  reviewDailyGoal: number;
};

export class PreferenceRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<UserPreferences> {
    const [record] = await this.db
      .select({ defaultWorkspace: users.defaultWorkspace, reviewDailyGoal: users.reviewDailyGoal })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return {
      defaultWorkspace: record?.defaultWorkspace ?? "sessions",
      reviewDailyGoal: record?.reviewDailyGoal ?? DEFAULT_REVIEW_DAILY_GOAL,
    };
  }

  async update(userId: string, input: { defaultWorkspace?: DefaultWorkspace | undefined; reviewDailyGoal?: number | undefined }): Promise<UserPreferences> {
    const changes = {
      ...(input.defaultWorkspace !== undefined ? { defaultWorkspace: input.defaultWorkspace } : {}),
      ...(input.reviewDailyGoal !== undefined ? { reviewDailyGoal: input.reviewDailyGoal } : {}),
    };
    if (Object.keys(changes).length > 0) {
      await this.db.update(users).set({ ...changes, updatedAt: new Date() }).where(eq(users.id, userId));
    }
    return this.get(userId);
  }
}

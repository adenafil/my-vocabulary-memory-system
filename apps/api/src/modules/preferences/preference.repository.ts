import { eq } from "drizzle-orm";
import type { Database } from "../../db/client";
import { users, type defaultWorkspaceValues } from "../../db/schema";

export type DefaultWorkspace = (typeof defaultWorkspaceValues)[number];
export class PreferenceRepository {
  constructor(private readonly db: Database) {}
  async get(userId: string): Promise<DefaultWorkspace> {
    const [record] = await this.db.select({ defaultWorkspace: users.defaultWorkspace }).from(users).where(eq(users.id, userId)).limit(1);
    return record?.defaultWorkspace ?? "sessions";
  }
  async update(userId: string, defaultWorkspace: DefaultWorkspace): Promise<DefaultWorkspace> {
    await this.db.update(users).set({ defaultWorkspace, updatedAt: new Date() }).where(eq(users.id, userId));
    return defaultWorkspace;
  }
}

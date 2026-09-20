import { and, eq, gt, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { sessions, users } from "../../db/schema";

export type AuthUserRecord = {
  id: string;
  username: string;
  passwordHash: string;
};

export type ActiveSessionRecord = {
  sessionId: string;
  userId: string;
  username: string;
  expiresAt: Date;
};

export interface AuthRepository {
  findUserByUsername(username: string): Promise<AuthUserRecord | null>;
  createSession(input: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  findActiveSessionByTokenHash(tokenHash: string, now: Date): Promise<ActiveSessionRecord | null>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;
  countUsers(): Promise<number>;
  createUser(input: AuthUserRecord): Promise<void>;
  resetPassword(userId: string, passwordHash: string): Promise<void>;
}

export class DrizzleAuthRepository implements AuthRepository {
  constructor(private readonly db: Database) {}

  async findUserByUsername(username: string): Promise<AuthUserRecord | null> {
    const [record] = await this.db
      .select({ id: users.id, username: users.username, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    return record ?? null;
  }

  async createSession(input: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    await this.db.insert(sessions).values(input);
  }

  async findActiveSessionByTokenHash(tokenHash: string, now: Date): Promise<ActiveSessionRecord | null> {
    const [record] = await this.db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        username: users.username,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);
    return record ?? null;
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    await this.db.delete(sessions).where(sql`${sessions.expiresAt} <= ${now}`);
  }

  async countUsers(): Promise<number> {
    const [record] = await this.db.select({ count: sql<number>`count(*)::int` }).from(users);
    return record?.count ?? 0;
  }

  async createUser(input: AuthUserRecord): Promise<void> {
    await this.db.insert(users).values(input);
  }

  async resetPassword(userId: string, passwordHash: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, userId));
      await tx.delete(sessions).where(eq(sessions.userId, userId));
    });
  }
}

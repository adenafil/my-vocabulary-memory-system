import { and, eq, gt, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { sessions, users } from "../../db/schema";

export type AuthUserRecord = {
  id: string;
  username: string;
  email: string | null;
  passwordHash: string;
};

export type UserIdentityRecord = {
  id: string;
  username: string;
  email: string | null;
};

export type ActiveSessionRecord = {
  sessionId: string;
  userId: string;
  username: string;
  expiresAt: Date;
};

export interface AuthRepository {
  findUserByEmail(email: string): Promise<AuthUserRecord | null>;
  findUserByUsername(username: string): Promise<AuthUserRecord | null>;
  listUserIdentities(): Promise<UserIdentityRecord[]>;
  updateEmail(userId: string, email: string): Promise<void>;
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

  async findUserByEmail(email: string): Promise<AuthUserRecord | null> {
    const [record] = await this.db
      .select({ id: users.id, username: users.username, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return record ?? null;
  }

  async findUserByUsername(username: string): Promise<AuthUserRecord | null> {
    const [record] = await this.db
      .select({ id: users.id, username: users.username, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    return record ?? null;
  }

  async listUserIdentities(): Promise<UserIdentityRecord[]> {
    return this.db
      .select({ id: users.id, username: users.username, email: users.email })
      .from(users)
      .orderBy(users.createdAt);
  }

  async updateEmail(userId: string, email: string): Promise<void> {
    await this.db.update(users).set({ email, updatedAt: new Date() }).where(eq(users.id, userId));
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

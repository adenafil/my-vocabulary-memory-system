import type {
  ActiveSessionRecord,
  AuthRepository,
  AuthUserRecord,
  UserIdentityRecord,
} from "../../src/modules/auth/auth.repository";

export class FakeAuthRepository implements AuthRepository {
  readonly users = new Map<string, AuthUserRecord>();
  readonly sessions = new Map<string, ActiveSessionRecord>();

  async findUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async findUserByUsername(username: string): Promise<AuthUserRecord | null> {
    return this.users.get(username) ?? null;
  }

  async listUserIdentities(): Promise<UserIdentityRecord[]> {
    return [...this.users.values()].map(({ id, username, email }) => ({ id, username, email }));
  }

  async updateEmail(userId: string, email: string): Promise<void> {
    const user = [...this.users.values()].find((candidate) => candidate.id === userId);
    if (!user) throw new Error("Test user does not exist.");
    this.users.set(user.username, { ...user, email });
  }

  async createSession(input: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    const user = [...this.users.values()].find((candidate) => candidate.id === input.userId);
    if (!user) throw new Error("Test user does not exist.");
    this.sessions.set(input.tokenHash, {
      sessionId: input.id,
      userId: input.userId,
      username: user.username,
      expiresAt: input.expiresAt,
    });
  }

  async findActiveSessionByTokenHash(tokenHash: string, now: Date): Promise<ActiveSessionRecord | null> {
    const session = this.sessions.get(tokenHash);
    return session && session.expiresAt > now ? session : null;
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    for (const [hash, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(hash);
    }
  }

  async countUsers(): Promise<number> {
    return this.users.size;
  }

  async createUser(input: AuthUserRecord): Promise<void> {
    this.users.set(input.username, input);
  }

  async resetPassword(userId: string, passwordHash: string): Promise<void> {
    const user = [...this.users.values()].find((candidate) => candidate.id === userId);
    if (!user) throw new Error("Test user does not exist.");
    this.users.set(user.username, { ...user, passwordHash });
    for (const [tokenHash, session] of this.sessions) {
      if (session.userId === userId) this.sessions.delete(tokenHash);
    }
  }
}

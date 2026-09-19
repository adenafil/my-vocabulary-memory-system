import type { AuthenticatedUser } from "../../http/request-context";
import { InvalidCredentialsError } from "../../http/errors";
import type { AuthRepository } from "./auth.repository";
import { generateSessionToken, hashSessionToken } from "./session-token";

const DUMMY_PASSWORD_HASH = "$argon2id$v=19$m=19456,t=2,p=1$gZpvF0N9+eQDq1m18t9WQ4fWfrW4VYus4LQDpgL1++0$djYzBiNeJmmc/fEGJl+UlbZ9K+tteWGOFnT39CO9vyo";

export type AuthSession = {
  token: string;
  expiresAt: Date;
  user: AuthenticatedUser;
};

export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly sessionTtlSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async login(username: string, password: string): Promise<AuthSession> {
    const normalizedUsername = username.normalize("NFKC").trim().toLocaleLowerCase("en-US");
    const user = await this.repository.findUserByUsername(normalizedUsername);
    const passwordIsValid = await Bun.password.verify(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);

    if (!user || !passwordIsValid) {
      throw new InvalidCredentialsError();
    }

    const token = generateSessionToken();
    const tokenHash = await hashSessionToken(token);
    const now = this.now();
    const expiresAt = new Date(now.getTime() + this.sessionTtlSeconds * 1_000);

    await this.repository.deleteExpiredSessions(now);
    await this.repository.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    return {
      token,
      expiresAt,
      user: { id: user.id, username: user.username },
    };
  }

  async authenticate(token: string): Promise<AuthenticatedUser | null> {
    const record = await this.repository.findActiveSessionByTokenHash(
      await hashSessionToken(token),
      this.now(),
    );
    return record ? { id: record.userId, username: record.username } : null;
  }

  async logout(token: string): Promise<void> {
    await this.repository.deleteSessionByTokenHash(await hashSessionToken(token));
  }
}

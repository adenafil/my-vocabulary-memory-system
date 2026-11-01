import type {
  ActiveApiKeyRecord,
  ApiKeyRecord,
  ApiKeyRepository,
  CreateApiKeyInput,
} from "../../src/modules/auth/api-key.repository";

export class FakeApiKeyRepository implements ApiKeyRepository {
  readonly keys = new Map<string, ApiKeyRecord>();
  readonly usernames = new Map<string, string>();

  async create(input: CreateApiKeyInput): Promise<ApiKeyRecord> {
    const record: ApiKeyRecord = {
      ...input,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.keys.set(record.id, record);
    return record;
  }

  async listForUser(userId: string): Promise<ApiKeyRecord[]> {
    return [...this.keys.values()]
      .filter((key) => key.userId === userId)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<ActiveApiKeyRecord | null> {
    const key = [...this.keys.values()].find((candidate) =>
      candidate.tokenHash === tokenHash &&
      candidate.revokedAt === null &&
      (candidate.expiresAt === null || candidate.expiresAt > now),
    );
    if (!key) return null;
    return {
      id: key.id,
      userId: key.userId,
      username: this.usernames.get(key.userId) ?? "owner",
      scopes: key.scopes,
    };
  }

  async revoke(userId: string, id: string, now: Date): Promise<boolean> {
    const key = this.keys.get(id);
    if (!key || key.userId !== userId || key.revokedAt !== null) return false;
    this.keys.set(id, { ...key, revokedAt: now });
    return true;
  }

  async touchLastUsed(id: string, now: Date): Promise<void> {
    const key = this.keys.get(id);
    if (key) this.keys.set(id, { ...key, lastUsedAt: now });
  }
}

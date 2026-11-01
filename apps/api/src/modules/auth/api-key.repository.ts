import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import type { Database } from "../../db/client";
import { apiKeys, users } from "../../db/schema";
import type { apiKeyScopeValues } from "../../db/schema";

export type ApiKeyScope = (typeof apiKeyScopeValues)[number];
export type ApiKeyRecord = typeof apiKeys.$inferSelect;

export type CreateApiKeyInput = {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  tokenHash: string;
  scopes: ApiKeyScope[];
  expiresAt: Date | null;
};

export type ActiveApiKeyRecord = {
  id: string;
  userId: string;
  username: string;
  scopes: ApiKeyScope[];
};

export interface ApiKeyRepository {
  create(input: CreateApiKeyInput): Promise<ApiKeyRecord>;
  listForUser(userId: string): Promise<ApiKeyRecord[]>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<ActiveApiKeyRecord | null>;
  revoke(userId: string, id: string, now: Date): Promise<boolean>;
  touchLastUsed(id: string, now: Date): Promise<void>;
}

export class DrizzleApiKeyRepository implements ApiKeyRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateApiKeyInput): Promise<ApiKeyRecord> {
    const [record] = await this.db.insert(apiKeys).values(input).returning();
    if (!record) throw new Error("API key insert did not return a record.");
    return record;
  }

  async listForUser(userId: string): Promise<ApiKeyRecord[]> {
    return this.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId))
      .orderBy(desc(apiKeys.createdAt));
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<ActiveApiKeyRecord | null> {
    const [record] = await this.db
      .select({
        id: apiKeys.id,
        userId: apiKeys.userId,
        username: users.username,
        scopes: apiKeys.scopes,
      })
      .from(apiKeys)
      .innerJoin(users, eq(users.id, apiKeys.userId))
      .where(and(
        eq(apiKeys.tokenHash, tokenHash),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
      ))
      .limit(1);
    return record ?? null;
  }

  async revoke(userId: string, id: string, now: Date): Promise<boolean> {
    const [record] = await this.db
      .update(apiKeys)
      .set({ revokedAt: now })
      .where(and(
        eq(apiKeys.id, id),
        eq(apiKeys.userId, userId),
        isNull(apiKeys.revokedAt),
      ))
      .returning({ id: apiKeys.id });
    return Boolean(record);
  }

  async touchLastUsed(id: string, now: Date): Promise<void> {
    await this.db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, id));
  }
}

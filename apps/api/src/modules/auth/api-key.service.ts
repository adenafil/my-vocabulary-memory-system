import { AppError } from "../../http/errors";
import type { ApiKeyRecord, ApiKeyRepository, ApiKeyScope } from "./api-key.repository";
import { apiKeyDisplayPrefix, generateApiKeyToken, hashApiKeyToken } from "./api-key-token";

export type ApiKeyView = {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type CreateApiKeyRequest = {
  name: string;
  expiresInDays?: number | undefined;
};

export type AuthenticatedApiKey = {
  userId: string;
  username: string;
  scopes: ApiKeyScope[];
};

export class ApiKeyService {
  constructor(
    private readonly repository: ApiKeyRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async create(userId: string, input: CreateApiKeyRequest): Promise<{ key: ApiKeyView; token: string }> {
    const token = generateApiKeyToken();
    const expiresAt = input.expiresInDays === undefined
      ? null
      : new Date(this.now().getTime() + input.expiresInDays * 86_400_000);

    const record = await this.repository.create({
      id: crypto.randomUUID(),
      userId,
      name: input.name,
      prefix: apiKeyDisplayPrefix(token),
      tokenHash: await hashApiKeyToken(token),
      scopes: ["video_import"],
      expiresAt,
    });
    return { key: toView(record), token };
  }

  async list(userId: string): Promise<ApiKeyView[]> {
    return (await this.repository.listForUser(userId)).map(toView);
  }

  async revoke(userId: string, id: string): Promise<void> {
    const revoked = await this.repository.revoke(userId, id, this.now());
    if (!revoked) {
      throw new AppError("API_KEY_NOT_FOUND", "API key was not found.", 404);
    }
  }

  async authenticate(token: string): Promise<AuthenticatedApiKey | null> {
    const record = await this.repository.findActiveByTokenHash(
      await hashApiKeyToken(token),
      this.now(),
    );
    if (!record) return null;
    // Metadata only; a slow write must not fail the request it authenticated.
    void this.repository.touchLastUsed(record.id, this.now()).catch(() => {});
    return { userId: record.userId, username: record.username, scopes: record.scopes };
  }
}

function toView(record: ApiKeyRecord): ApiKeyView {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    scopes: record.scopes,
    lastUsedAt: record.lastUsedAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
  };
}

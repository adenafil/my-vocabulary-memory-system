import { api } from "@/lib/api-client";
import type { ApiKey } from "@/types/api";

export function listApiKeys() {
  return api<{ keys: ApiKey[] }>("/api/v1/api-keys");
}

export type CreateApiKeyInput = {
  name: string;
  expiresInDays?: number;
};

export function createApiKey(input: CreateApiKeyInput) {
  return api<{ key: ApiKey; token: string }>("/api/v1/api-keys", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function revokeApiKey(id: string) {
  return api<void>(`/api/v1/api-keys/${id}`, { method: "DELETE" });
}

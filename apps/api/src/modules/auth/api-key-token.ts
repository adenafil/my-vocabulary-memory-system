const textEncoder = new TextEncoder();

const API_KEY_PREFIX = "wk_";

/** Tokens are shown once; only their hash reaches the database. */
export function generateApiKeyToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `${API_KEY_PREFIX}${Buffer.from(bytes).toString("base64url")}`;
}

export async function hashApiKeyToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(token));
  return Buffer.from(digest).toString("hex");
}

/** Enough of the token for the owner to recognise it in a list. */
export function apiKeyDisplayPrefix(token: string): string {
  return token.slice(0, API_KEY_PREFIX.length + 8);
}

export function looksLikeApiKey(token: string): boolean {
  return token.startsWith(API_KEY_PREFIX);
}

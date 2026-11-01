import type { MiddlewareHandler } from "hono";

export type AuthenticatedUser = {
  id: string;
  username: string;
};

/** How the current request proved its identity. */
export type AuthKind = "session" | "api_key";

export type AppVariables = {
  requestId: string;
  user: AuthenticatedUser | null;
  sessionToken: string | null;
  authKind: AuthKind | null;
  apiKeyScopes: string[];
};

export const requestContext: MiddlewareHandler<{ Variables: AppVariables }> = async (context, next) => {
  const requestId = crypto.randomUUID();
  context.set("requestId", requestId);
  context.set("user", null);
  context.set("sessionToken", null);
  context.set("authKind", null);
  context.set("apiKeyScopes", []);
  context.header("X-Request-Id", requestId);
  await next();
};

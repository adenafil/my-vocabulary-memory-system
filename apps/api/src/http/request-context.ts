import type { MiddlewareHandler } from "hono";

export type AuthenticatedUser = {
  id: string;
  username: string;
};

export type AppVariables = {
  requestId: string;
  user: AuthenticatedUser | null;
  sessionToken: string | null;
};

export const requestContext: MiddlewareHandler<{ Variables: AppVariables }> = async (context, next) => {
  const requestId = crypto.randomUUID();
  context.set("requestId", requestId);
  context.set("user", null);
  context.set("sessionToken", null);
  context.header("X-Request-Id", requestId);
  await next();
};

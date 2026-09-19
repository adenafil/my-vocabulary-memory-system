import type { MiddlewareHandler } from "hono";
import type { AppConfig } from "../../config/env";
import { UnauthorizedError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import type { AuthService } from "./auth.service";
import { readSessionCookie } from "./session-cookie";

export function sessionMiddleware(
  authService: AuthService,
  config: Pick<AppConfig, "NODE_ENV" | "SESSION_COOKIE_NAME" | "SESSION_TTL_SECONDS">,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    const token = readSessionCookie(context, config);
    if (token) {
      const user = await authService.authenticate(token);
      if (user) {
        context.set("user", user);
        context.set("sessionToken", token);
      }
    }
    await next();
  };
}

export const requireSession: MiddlewareHandler<{ Variables: AppVariables }> = async (context, next) => {
  if (!context.get("user")) {
    throw new UnauthorizedError();
  }
  await next();
};

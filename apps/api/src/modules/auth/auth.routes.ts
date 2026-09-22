import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import type { AppConfig } from "../../config/env";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "./auth.middleware";
import { loginRateLimit } from "./login-rate-limit";
import { loginSchema } from "./auth.schemas";
import type { AuthService } from "./auth.service";
import { clearSessionCookie, setSessionCookie } from "./session-cookie";

type AuthConfig = Pick<AppConfig, "NODE_ENV" | "SESSION_COOKIE_NAME" | "SESSION_TTL_SECONDS" | "API_PROXY_SECRET">;

export function createAuthRoutes(authService: AuthService, config: AuthConfig) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.post(
    "/login",
    loginRateLimit({ limit: 10, windowMs: 15 * 60 * 1_000, trustedProxySecret: config.API_PROXY_SECRET }),
    zValidator("json", loginSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => {
      const input = context.req.valid("json");
      const session = await authService.login(input.username, input.password);
      setSessionCookie(context, config, session.token, session.expiresAt);
      return context.json({ user: session.user }, 200);
    },
  );

  routes.post("/logout", requireSession, async (context) => {
    const token = context.get("sessionToken");
    if (token) await authService.logout(token);
    clearSessionCookie(context, config);
    return context.body(null, 204);
  });

  routes.get("/session", requireSession, (context) => context.json({ user: context.get("user") }));

  return routes;
}

import type { Context, MiddlewareHandler } from "hono";
import type { AppConfig } from "../../config/env";
import { ForbiddenError, UnauthorizedError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import type { ApiKeyService } from "./api-key.service";
import type { AuthService } from "./auth.service";
import { readSessionCookie } from "./session-cookie";

type AuthConfig = Pick<AppConfig, "NODE_ENV" | "SESSION_COOKIE_NAME" | "SESSION_TTL_SECONDS">;

export function sessionMiddleware(
  authService: AuthService,
  config: AuthConfig,
  apiKeyService?: ApiKeyService,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    const token = readSessionCookie(context, config);
    if (token) {
      const user = await authService.authenticate(token);
      if (user) {
        context.set("user", user);
        context.set("sessionToken", token);
        context.set("authKind", "session");
        await next();
        return;
      }
      // A stale cookie must not shadow a valid API key on the remote routes.
    }

    const apiKey = readApiKeyHeader(context);
    if (apiKey && apiKeyService) {
      const authenticated = await apiKeyService.authenticate(apiKey);
      if (authenticated) {
        context.set("user", { id: authenticated.userId, username: authenticated.username });
        context.set("authKind", "api_key");
        context.set("apiKeyScopes", authenticated.scopes);
      }
    }
    await next();
  };
}

/**
 * Browser routes stay cookie-only. An API key must never be able to manage
 * keys, delete captures, or read the archive.
 */
export const requireSession: MiddlewareHandler<{ Variables: AppVariables }> = async (context, next) => {
  if (!context.get("user") || context.get("authKind") !== "session") {
    throw new UnauthorizedError();
  }
  await next();
};

export function requireApiKeyScope(scope: string): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    if (!context.get("user")) {
      throw new UnauthorizedError();
    }
    if (context.get("authKind") !== "api_key") {
      throw new ForbiddenError("This endpoint requires an API key.");
    }
    if (!context.get("apiKeyScopes").includes(scope)) {
      throw new ForbiddenError(`This API key is missing the ${scope} scope.`);
    }
    await next();
  };
}

/**
 * Remote import routes are used by both the Termux client (API key) and the
 * browser/PWA client (session cookie). A session is already user-scoped, so it
 * needs no extra scope; an API key must still carry the requested scope.
 */
export function requireSessionOrApiKeyScope(scope: string): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    if (!context.get("user")) {
      throw new UnauthorizedError();
    }
    const authKind = context.get("authKind");
    if (authKind === "session") {
      await next();
      return;
    }
    if (authKind === "api_key") {
      if (!context.get("apiKeyScopes").includes(scope)) {
        throw new ForbiddenError(`This API key is missing the ${scope} scope.`);
      }
      await next();
      return;
    }
    throw new ForbiddenError("This endpoint requires a session or an API key.");
  };
}

function readApiKeyHeader(context: Context<{ Variables: AppVariables }>): string | null {
  const header = context.req.header("x-api-key")?.trim();
  if (header) return header;

  const authorization = context.req.header("authorization")?.trim();
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return authorization.slice("bearer ".length).trim() || null;
  }
  return null;
}

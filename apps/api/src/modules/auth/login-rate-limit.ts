import type { MiddlewareHandler } from "hono";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";

export function loginRateLimit(options: { limit: number; windowMs: number }): MiddlewareHandler<{ Variables: AppVariables }> {
  let attempt = { count: 0, resetAt: 0 };

  return async (_context, next) => {
    const now = Date.now();
    if (attempt.resetAt <= now) {
      attempt = { count: 0, resetAt: now + options.windowMs };
    }

    if (attempt.count >= options.limit) {
      throw new AppError("RATE_LIMITED", "Too many login attempts. Try again later.", 429);
    }

    attempt.count += 1;
    await next();
  };
}

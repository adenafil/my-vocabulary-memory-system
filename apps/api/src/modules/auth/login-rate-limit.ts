import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "@hono/bun";
import { timingSafeEqual } from "node:crypto";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";

type AppContext = Context<{ Variables: AppVariables }>;
type Attempt = { count: number; resetAt: number };
type KeyResolver = (context: AppContext) => string | Promise<string>;

function secretsMatch(expected: string | undefined, actual: string | undefined): boolean {
  if (!expected || !actual) return false;
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return expectedBytes.byteLength === actualBytes.byteLength && timingSafeEqual(expectedBytes, actualBytes);
}

function defaultClientKey(context: AppContext, trustedProxySecret: string | undefined): string {
  const forwardedAddress = context.req.header("x-wordkeep-client-ip")?.trim();
  const forwardedSecret = context.req.header("x-wordkeep-proxy-secret");
  if (forwardedAddress && secretsMatch(trustedProxySecret, forwardedSecret)) return forwardedAddress;

  const cloudflareAddress = context.req.header("cf-connecting-ip")?.trim();
  if (cloudflareAddress) return cloudflareAddress;

  try {
    return getConnInfo(context).remote.address ?? "unknown";
  } catch {
    // Synthetic requests in tests do not expose connection information.
    return "unknown";
  }
}

async function defaultIdentityKey(context: AppContext): Promise<string> {
  try {
    const payload = await context.req.raw.clone().json() as { username?: unknown };
    if (typeof payload.username !== "string") return "unknown";
    return payload.username.normalize("NFKC").trim().toLocaleLowerCase("en-US") || "unknown";
  } catch {
    return "unknown";
  }
}

export function loginRateLimit(options: {
  limit: number;
  windowMs: number;
  clientKey?: KeyResolver;
  identityKey?: KeyResolver;
  trustedProxySecret?: string | undefined;
  now?: () => number;
}): MiddlewareHandler<{ Variables: AppVariables }> {
  const clientAttempts = new Map<string, Attempt>();
  const identityAttempts = new Map<string, Attempt>();
  const clientKeyFor = options.clientKey ?? ((context) => defaultClientKey(context, options.trustedProxySecret));
  const identityKeyFor = options.identityKey ?? defaultIdentityKey;
  const nowFor = options.now ?? Date.now;
  let nextCleanupAt = 0;

  const cleanupExpiredAttempts = (now: number) => {
    if (now < nextCleanupAt) return;
    for (const attempts of [clientAttempts, identityAttempts]) {
      for (const [key, attempt] of attempts) {
        if (attempt.resetAt <= now) attempts.delete(key);
      }
    }
    nextCleanupAt = now + options.windowMs;
  };

  const reserve = (attempts: Map<string, Attempt>, key: string, now: number): Attempt | null => {
    const existing = attempts.get(key);
    const attempt = !existing || existing.resetAt <= now
      ? { count: 0, resetAt: now + options.windowMs }
      : existing;
    if (attempt.count >= options.limit) return null;
    attempt.count += 1;
    attempts.set(key, attempt);
    return attempt;
  };

  const rollback = (attempts: Map<string, Attempt>, key: string, attempt: Attempt) => {
    if (attempts.get(key) !== attempt) return;
    attempt.count = Math.max(0, attempt.count - 1);
    if (attempt.count === 0) attempts.delete(key);
  };

  const clear = (attempts: Map<string, Attempt>, key: string, attempt: Attempt) => {
    if (attempts.get(key) === attempt) attempts.delete(key);
  };

  return async (context, next) => {
    const now = nowFor();
    cleanupExpiredAttempts(now);

    const clientKey = await clientKeyFor(context);
    const clientAttempt = reserve(clientAttempts, clientKey, now);
    if (!clientAttempt) {
      throw new AppError("RATE_LIMITED", "Too many login attempts. Try again later.", 429);
    }

    const identityKey = await identityKeyFor(context);
    const identityAttempt = reserve(identityAttempts, identityKey, now);
    if (!identityAttempt) {
      rollback(clientAttempts, clientKey, clientAttempt);
      throw new AppError("RATE_LIMITED", "Too many login attempts. Try again later.", 429);
    }

    try {
      await next();
    } catch (error) {
      if (!(error instanceof AppError && error.code === "INVALID_CREDENTIALS")) {
        rollback(clientAttempts, clientKey, clientAttempt);
        rollback(identityAttempts, identityKey, identityAttempt);
      }
      throw error;
    }

    if (context.res.status >= 200 && context.res.status < 300) {
      clear(clientAttempts, clientKey, clientAttempt);
      clear(identityAttempts, identityKey, identityAttempt);
    } else if (context.res.status !== 401) {
      rollback(clientAttempts, clientKey, clientAttempt);
      rollback(identityAttempts, identityKey, identityAttempt);
    }
  };
}

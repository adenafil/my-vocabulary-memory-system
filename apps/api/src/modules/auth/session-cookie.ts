import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppConfig } from "../../config/env";
import type { AppVariables } from "../../http/request-context";

type CookieConfig = Pick<AppConfig, "NODE_ENV" | "SESSION_COOKIE_NAME" | "SESSION_TTL_SECONDS">;

export function readSessionCookie(context: Context, config: CookieConfig): string | null {
  return getCookie(context, config.SESSION_COOKIE_NAME) ?? null;
}

export function setSessionCookie(
  context: Context<{ Variables: AppVariables }>,
  config: CookieConfig,
  token: string,
  expiresAt: Date,
): void {
  setCookie(context, config.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: config.SESSION_TTL_SECONDS,
    expires: expiresAt,
  });
}

export function clearSessionCookie(context: Context, config: CookieConfig): void {
  deleteCookie(context, config.SESSION_COOKIE_NAME, {
    secure: config.NODE_ENV === "production",
    path: "/",
  });
}

import type { MiddlewareHandler } from "hono";
import type { AppVariables } from "./request-context";

type WriteLog = (entry: string) => void;

export function requestLogger(write: WriteLog | undefined = console.log): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    const startedAt = performance.now();
    await next();

    write(
      JSON.stringify({
        level: "info",
        requestId: context.get("requestId"),
        method: context.req.method,
        path: new URL(context.req.url).pathname,
        status: context.res.status,
        durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      }),
    );
  };
}

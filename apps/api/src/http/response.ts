import type { Context } from "hono";
import type { AppVariables } from "./request-context";
import type { ErrorDetail } from "./errors";

export function errorResponse(
  context: Context<{ Variables: AppVariables }>,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503,
  code: string,
  message: string,
  details?: ReadonlyArray<ErrorDetail>,
) {
  return context.json(
    {
      error: {
        code,
        message,
        requestId: context.get("requestId"),
        ...(details ? { details } : {}),
      },
    },
    status,
  );
}

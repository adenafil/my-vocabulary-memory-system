import type { Context } from "hono";
import type { AppVariables } from "./request-context";
import { errorResponse } from "./response";

export function validationErrorResponse(
  result: {
    success: false;
    error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> };
  },
  context: Context<{ Variables: AppVariables }>,
) {
  return errorResponse(
    context,
    400,
    "VALIDATION_ERROR",
    "Request contains invalid fields.",
    result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  );
}

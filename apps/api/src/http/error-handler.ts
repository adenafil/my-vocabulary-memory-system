import type { ErrorHandler, NotFoundHandler } from "hono";
import { AppError } from "./errors";
import type { AppVariables } from "./request-context";
import { errorResponse } from "./response";

export const errorHandler: ErrorHandler<{ Variables: AppVariables }> = (error, context) => {
  if (error instanceof AppError) {
    return errorResponse(context, error.status, error.code, error.message, error.details);
  }

  console.error(
    JSON.stringify({
      level: "error",
      requestId: context.get("requestId"),
      message: error.message,
      stack: error.stack,
    }),
  );

  return errorResponse(context, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
};

export const notFoundHandler: NotFoundHandler<{ Variables: AppVariables }> = (context) =>
  errorResponse(context, 404, "NOT_FOUND", "The requested resource was not found.");

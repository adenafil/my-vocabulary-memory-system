import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { termIdSchema } from "../terms/term.schemas";
import { createReviewSchema, nextReviewQuerySchema } from "./review.schemas";
import type { ReviewService } from "./review.service";

export function createReviewRoutes(service: ReviewService) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.get(
    "/reviews/next",
    requireSession,
    zValidator("query", nextReviewQuerySchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const query = context.req.valid("query");
      const candidate = await service.next(query.recognition);
      if (!candidate) return context.json({ candidate: null });
      return context.json({ candidate });
    },
  );

  routes.post(
    "/terms/:termId/reviews",
    requireSession,
    zValidator("param", termIdSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    zValidator("json", createReviewSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(
      { review: await service.create(context.req.valid("param").termId, context.req.valid("json")) },
      201,
    ),
  );

  routes.get(
    "/terms/:termId/reviews",
    requireSession,
    zValidator("param", termIdSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json({ reviews: await service.listByTerm(context.req.valid("param").termId) }),
  );

  return routes;
}

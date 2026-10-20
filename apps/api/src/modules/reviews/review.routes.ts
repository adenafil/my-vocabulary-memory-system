import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { DEFAULT_REVIEW_DAILY_GOAL } from "../../db/schema";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { PreferenceRepository } from "../preferences/preference.repository";
import { termIdSchema } from "../terms/term.schemas";
import { createReviewSchema, nextReviewQuerySchema, nextReviewRequestSchema } from "./review.schemas";
import type { ReviewService } from "./review.service";

export function createReviewRoutes(service: ReviewService, preferences?: PreferenceRepository) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.get(
    "/reviews/progress",
    requireSession,
    async (context) => {
      const goal = preferences
        ? (await preferences.get(context.get("user")!.id)).reviewDailyGoal
        : DEFAULT_REVIEW_DAILY_GOAL;
      return context.json(await service.progress(goal));
    },
  );

  routes.get(
    "/reviews/next",
    requireSession,
    zValidator("query", nextReviewQuerySchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const query = context.req.valid("query");
      const result = await service.next({ recognitions: query.recognition });
      return context.json({ candidate: result.candidate });
    },
  );

  routes.post(
    "/reviews/next",
    requireSession,
    zValidator("json", nextReviewRequestSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const input = context.req.valid("json");
      return context.json(await service.next({
        recognitions: input.recognition,
        excludedTermIds: input.excludedTermIds,
        includeRecent: input.includeRecent,
        seed: input.seed,
      }));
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

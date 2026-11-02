import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { DEFAULT_REVIEW_DAILY_GOAL, DEFAULT_REVIEW_INTERVAL_DAYS } from "../../db/schema";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { PreferenceRepository } from "../preferences/preference.repository";
import { statsActivityQuerySchema, statsTermsQuerySchema } from "./stats.schemas";
import type { StatsService } from "./stats.service";

export function createStatsRoutes(service: StatsService, preferences?: PreferenceRepository) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.get("/overview", requireSession, async (context) => context.json(await service.overview()));
  routes.get("/learning", requireSession, async (context) => {
    const stored = preferences ? await preferences.get(context.get("user")!.id) : null;
    return context.json(await service.learning(
      new Date(),
      stored?.reviewIntervalDays ?? DEFAULT_REVIEW_INTERVAL_DAYS,
    ));
  });
  routes.get("/review-health", requireSession, async (context) => {
    const stored = preferences ? await preferences.get(context.get("user")!.id) : null;
    return context.json(await service.reviewHealth(
      stored?.reviewDailyGoal ?? DEFAULT_REVIEW_DAILY_GOAL,
      stored?.reviewIntervalDays ?? DEFAULT_REVIEW_INTERVAL_DAYS,
    ));
  });
  routes.get("/activity/years", requireSession, async (context) => context.json(await service.activityYears()));
  routes.get("/activity", requireSession, zValidator("query", statsActivityQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await service.activity({
      ...(query.days !== undefined ? { days: query.days as 7 | 30 | 365 } : {}),
      ...(query.start !== undefined ? { start: query.start } : {}),
      ...(query.end !== undefined ? { end: query.end } : {}),
    }));
  });
  routes.get("/terms", requireSession, zValidator("query", statsTermsQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await service.terms({
      sort: query.sort,
      limit: query.limit,
      ...(query.seed ? { seed: query.seed } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
    }));
  });
  return routes;
}

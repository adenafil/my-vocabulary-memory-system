import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { statsActivityQuerySchema, statsTermsQuerySchema } from "./stats.schemas";
import type { StatsService } from "./stats.service";

export function createStatsRoutes(service: StatsService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.get("/overview", requireSession, async (context) => context.json(await service.overview()));
  routes.get("/activity", requireSession, zValidator("query", statsActivityQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await service.activity(query.days as 7 | 30 | 365));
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

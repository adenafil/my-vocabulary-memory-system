import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { searchQuerySchema } from "./search.schemas";
import type { SearchService } from "./search.service";

export function createSearchRoutes(service: SearchService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.get("/", requireSession, zValidator("query", searchQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await service.search(query.query, query.limit));
  });
  return routes;
}

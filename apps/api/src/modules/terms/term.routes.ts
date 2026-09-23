import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { createTermSchema, mergeTermSchema, termDetailQuerySchema, termIdSchema, termSearchSchema, updateTermSchema } from "./term.schemas";
import type { TermService } from "./term.service";

export function createTermRoutes(service: TermService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);
  routes.get("/", zValidator("query", termSearchSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json({ terms: await service.search(query.query, query.limit) });
  });
  routes.post("/", zValidator("json", createTermSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => context.json({ term: await service.create(context.req.valid("json")) }, 201));
  routes.patch("/:termId", zValidator("param", termIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), zValidator("json", updateTermSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => context.json({ term: await service.update(context.req.valid("param").termId, context.req.valid("json")) }));
  routes.post("/:termId/merge", zValidator("param", termIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), zValidator("json", mergeTermSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => context.json(await service.merge(context.req.valid("param").termId, context.req.valid("json"))));
  routes.get("/:termId", zValidator("param", termIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), zValidator("query", termDetailQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => context.json(await service.getDetail(context.req.valid("param").termId, context.req.valid("query").order)));
  return routes;
}

import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { CaptureService } from "../captures/capture.service";
import { bulkDeleteCaptureSessionsSchema, captureSessionIdSchema, captureSessionInputSchema, captureSessionListSchema, captureSessionPinSchema, createUploadBatchSchema, deleteCaptureSessionQuerySchema, sessionCaptureListSchema, sessionTermListSchema, sessionTermPositionInputSchema, sessionTermPositionQuerySchema, sessionTermSortInputSchema } from "./capture-session.schemas";
import type { CaptureSessionService } from "./capture-session.service";
import type { SessionTermService } from "./session-term.service";

export function createCaptureSessionRoutes(service: CaptureSessionService, captures: CaptureService, terms?: SessionTermService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);
  routes.get("/", zValidator("query", captureSessionListSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await service.list({ limit: query.limit, ...(query.cursor ? { cursor: query.cursor } : {}), ...(query.query ? { query: query.query } : {}) }));
  });
  routes.post("/", zValidator("json", captureSessionInputSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    const session = await service.create({ name: input.name ?? null, sourceType: input.sourceType ?? null, sourceTitle: input.sourceTitle ?? null, sourceDetail: input.sourceDetail ?? null, sourceUrl: input.sourceUrl ?? null, encounteredAt: input.encounteredAt ? new Date(input.encounteredAt) : null });
    return context.json({ session }, 201);
  });
  routes.post("/bulk-delete", zValidator("json", bulkDeleteCaptureSessionsSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    return context.json(await service.deleteMany(input.sessionIds, input.captureDisposition));
  });
  routes.get("/:sessionId", zValidator("param", captureSessionIdSchema), async (context) => context.json({ session: await service.get(context.req.valid("param").sessionId) }));
  routes.patch("/:sessionId/pin", zValidator("param", captureSessionIdSchema), zValidator("json", captureSessionPinSchema), async (context) => {
    const session = await service.setPinned(context.req.valid("param").sessionId, context.req.valid("json").pinned);
    return context.json({ session });
  });
  routes.patch("/:sessionId", zValidator("param", captureSessionIdSchema), zValidator("json", captureSessionInputSchema), async (context) => {
    const input = context.req.valid("json");
    const update = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Parameters<CaptureSessionService["update"]>[1];
    if (input.encounteredAt !== undefined) update.encounteredAt = input.encounteredAt ? new Date(input.encounteredAt) : null;
    const session = await service.update(context.req.valid("param").sessionId, update);
    return context.json({ session });
  });
  routes.get("/:sessionId/captures", zValidator("param", captureSessionIdSchema), zValidator("query", sessionCaptureListSchema), async (context) => {
    await service.get(context.req.valid("param").sessionId);
    const query = context.req.valid("query");
    return context.json(await captures.list({ ...(query.status !== "all" ? { status: query.status } : {}), limit: query.limit, captureSessionId: context.req.valid("param").sessionId, ...(query.cursor ? { cursor: query.cursor } : {}), sort: query.sort, ...(query.seed ? { seed: query.seed } : {}), ...(query.query ? { query: query.query } : {}) }));
  });
  if (terms) {
    routes.get("/:sessionId/terms/sort", zValidator("param", captureSessionIdSchema), async (context) => {
      return context.json({
        sort: await terms.getSort({ sessionId: context.req.valid("param").sessionId }),
      });
    });
    routes.put("/:sessionId/terms/sort", zValidator("param", captureSessionIdSchema), zValidator("json", sessionTermSortInputSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
      const input = context.req.valid("json");
      return context.json({
        sort: await terms.saveSort({
          sessionId: context.req.valid("param").sessionId,
          sort: input.sort,
        }),
      });
    });
    routes.get("/:sessionId/terms/position", zValidator("param", captureSessionIdSchema), zValidator("query", sessionTermPositionQuerySchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
      const query = context.req.valid("query");
      return context.json({
        position: await terms.getReadingPosition({
          sessionId: context.req.valid("param").sessionId,
          sort: query.sort,
        }),
      });
    });
    routes.put("/:sessionId/terms/position", zValidator("param", captureSessionIdSchema), zValidator("json", sessionTermPositionInputSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
      const input = context.req.valid("json");
      return context.json({
        position: await terms.saveReadingPosition({
          sessionId: context.req.valid("param").sessionId,
          sort: input.sort,
          encounterId: input.encounterId,
        }),
      });
    });
    routes.get("/:sessionId/terms", zValidator("param", captureSessionIdSchema), zValidator("query", sessionTermListSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
      const query = context.req.valid("query");
      return context.json(await terms.list({
        sessionId: context.req.valid("param").sessionId,
        sort: query.sort,
        limit: query.limit,
        ...(query.cursor ? { cursor: query.cursor } : {}),
        ...(query.query ? { query: query.query } : {}),
      }));
    });
  }
  routes.delete("/:sessionId", zValidator("param", captureSessionIdSchema), zValidator("query", deleteCaptureSessionQuerySchema), async (context) => {
    await service.delete(context.req.valid("param").sessionId, context.req.valid("query").captureDisposition);
    return context.body(null, 204);
  });
  return routes;
}

export function createUploadBatchRoutes(service: CaptureSessionService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.post("/", requireSession, zValidator("json", createUploadBatchSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    return context.json({ batch: await service.createUploadBatch(input.captureSessionId ?? null, input.expectedCount) }, 201);
  });
  return routes;
}

import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { captureIdSchema } from "../captures/capture.schemas";
import { createEncounterSchema, encounterIdSchema, importEncountersSchema, updateEncounterSchema } from "./encounter.schemas";
import type { EncounterService } from "./encounter.service";

export function createCaptureEncounterRoutes(service: EncounterService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.post("/:captureId/encounters", requireSession,
    zValidator("param", captureIdSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    zValidator("json", createEncounterSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    async (context) => context.json({ encounter: await service.create(context.req.valid("param").captureId, context.req.valid("json")) }, 201),
  );
  routes.post("/:captureId/encounters/import", requireSession,
    zValidator("param", captureIdSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    zValidator("json", importEncountersSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    async (context) => context.json(await service.importBatch(context.req.valid("param").captureId, context.req.valid("json")), 201),
  );
  return routes;
}

export function createEncounterRoutes(service: EncounterService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.patch("/:encounterId", requireSession,
    zValidator("param", encounterIdSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    zValidator("json", updateEncounterSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    async (context) => {
      const input = Object.fromEntries(Object.entries(context.req.valid("json")).filter(([, value]) => value !== undefined));
      return context.json({ encounter: await service.update(context.req.valid("param").encounterId, input) });
    },
  );
  routes.delete("/:encounterId", requireSession,
    zValidator("param", encounterIdSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }),
    async (context) => { await service.delete(context.req.valid("param").encounterId); return context.body(null, 204); },
  );
  return routes;
}

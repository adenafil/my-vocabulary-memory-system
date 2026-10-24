import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import {
  pauseNotificationsSchema,
  subscribeNotificationSchema,
  unsubscribeNotificationSchema,
  updateNotificationSettingsSchema,
} from "./notification.schemas";
import type { NotificationService } from "./notification.service";

/**
 * Owner-scoped controls for ambient review cards. The scheduler lives in the
 * API process; these endpoints only persist intent and device registrations.
 */
export function createNotificationRoutes(service: NotificationService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);

  routes.get("/", async (context) => context.json(await service.getState(context.get("user")!.id)));

  routes.patch(
    "/",
    zValidator("json", updateNotificationSettingsSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(
      await service.updateSettings(context.get("user")!.id, context.req.valid("json")),
    ),
  );

  routes.post(
    "/subscriptions",
    zValidator("json", subscribeNotificationSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const userAgent = context.req.header("user-agent")?.slice(0, 400) ?? null;
      const subscription = await service.subscribe(
        context.get("user")!.id,
        context.req.valid("json"),
        userAgent,
      );
      return context.json(subscription, 201);
    },
  );

  routes.delete(
    "/subscriptions",
    zValidator("json", unsubscribeNotificationSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      await service.unsubscribe(context.get("user")!.id, context.req.valid("json").endpoint);
      return context.body(null, 204);
    },
  );

  routes.post("/test", async (context) => context.json(await service.sendTest(context.get("user")!.id)));

  routes.post(
    "/pause",
    zValidator("json", pauseNotificationsSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(
      await service.pause(context.get("user")!.id, context.req.valid("json")),
    ),
  );

  return routes;
}

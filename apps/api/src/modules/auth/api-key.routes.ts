import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { UnauthorizedError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "./auth.middleware";
import { apiKeyIdSchema, createApiKeySchema } from "./api-key.schemas";
import type { ApiKeyService } from "./api-key.service";

export function createApiKeyRoutes(service: ApiKeyService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);

  routes.get("/", async (context) => {
    return context.json({ keys: await service.list(requireUser(context).id) });
  });

  routes.post("/", zValidator("json", createApiKeySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const created = await service.create(requireUser(context).id, context.req.valid("json"));
    return context.json(created, 201);
  });

  routes.delete("/:keyId", zValidator("param", apiKeyIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    await service.revoke(requireUser(context).id, context.req.valid("param").keyId);
    return context.body(null, 204);
  });

  return routes;
}

function requireUser(context: Context<{ Variables: AppVariables }>) {
  const user = context.get("user");
  if (!user) throw new UnauthorizedError();
  return user;
}

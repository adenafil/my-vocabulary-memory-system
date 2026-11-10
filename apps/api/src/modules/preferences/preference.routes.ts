import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  AI_PROMPT_MCP_NAME_MAX,
  defaultWorkspaceValues,
  REVIEW_DAILY_GOAL_MAX,
  REVIEW_DAILY_GOAL_MIN,
  REVIEW_INTERVAL_DAYS_MAX,
  REVIEW_INTERVAL_DAYS_MIN,
} from "../../db/schema";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { PreferenceRepository } from "./preference.repository";

const updatePreferencesSchema = z.strictObject({
  defaultWorkspace: z.enum(defaultWorkspaceValues).optional(),
  reviewDailyGoal: z.number().int().min(REVIEW_DAILY_GOAL_MIN).max(REVIEW_DAILY_GOAL_MAX).optional(),
  reviewIntervalDays: z.number().int().min(REVIEW_INTERVAL_DAYS_MIN).max(REVIEW_INTERVAL_DAYS_MAX).optional(),
  aiPromptMcpName: z.string().trim().max(AI_PROMPT_MCP_NAME_MAX).nullable().optional(),
  aiPromptUseMcp: z.boolean().optional(),
});

export function createPreferenceRoutes(repository: PreferenceRepository) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);
  routes.get("/", async (context) => context.json(await repository.get(context.get("user")!.id)));
  routes.patch(
    "/",
    zValidator("json", updatePreferencesSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(await repository.update(context.get("user")!.id, context.req.valid("json"))),
  );
  return routes;
}

import { Hono } from "hono";
import { errorResponse } from "../../http/response";
import type { AppVariables } from "../../http/request-context";
import type { ReadinessCheck } from "./health.service";

export function createHealthRoutes(readiness: ReadinessCheck) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.get("/live", (context) => context.json({ status: "ok" }));
  routes.get("/ready", async (context) => {
    try {
      if (await readiness.check()) {
        return context.json({ status: "ready" });
      }
    } catch {
      // Readiness failures intentionally omit dependency details.
    }

    return errorResponse(context, 503, "NOT_READY", "The service is not ready.");
  });

  return routes;
}

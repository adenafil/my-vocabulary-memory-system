import { Hono } from "hono";
import type { AppVariables } from "../../http/request-context";
import { requireSession } from "../auth/auth.middleware";
import type { ExportService } from "./export.service";

export function createExportRoutes(service: ExportService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.get("/", requireSession, async (context) => {
    const dump = await service.dump();
    const date = dump.exportedAt.slice(0, 10);
    context.header("Content-Disposition", `attachment; filename="wordkeep-export-${date}.json"`);
    return context.json(dump);
  });
  return routes;
}

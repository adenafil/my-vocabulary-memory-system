import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { SubtitleImportService } from "./subtitle-import.service";
import { MAX_SUBTITLE_FILE_BYTES } from "./subtitle-parser";

export const subtitleImportIdSchema = z.strictObject({ importId: z.uuid() });
export const subtitleImportListQuerySchema = z.strictObject({ captureSessionId: z.uuid().optional() });

// The multipart envelope adds a boundary, part headers, and the optional
// `captureSessionId` field. Keep a bounded headroom above the file limit so
// those do not reject a valid file; the service still enforces the exact file
// size after parsing.
export const MAX_SUBTITLE_UPLOAD_BYTES = MAX_SUBTITLE_FILE_BYTES + 1024 * 1024;

export function createSubtitleImportRoutes(service: SubtitleImportService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);

  routes.get("/", zValidator("query", subtitleImportListQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json({
      imports: await service.listActive(query.captureSessionId ? { captureSessionId: query.captureSessionId } : undefined),
    });
  });

  routes.post("/", bodyLimit({
    maxSize: MAX_SUBTITLE_UPLOAD_BYTES,
    onError: () => {
      throw new AppError("SUBTITLE_FILE_TOO_LARGE", "The subtitle file exceeds the size limit.", 413);
    },
  }), async (context) => {
    let body: Record<string, string | File>;
    try {
      body = await context.req.parseBody({ all: false });
    } catch {
      throw new AppError("INVALID_MULTIPART_BODY", "A multipart subtitle upload is required.", 400);
    }

    const file = body.file;
    if (!(file instanceof File)) {
      throw new AppError("SUBTITLE_FILE_REQUIRED", "The file field is required.", 400);
    }

    const rawSessionId = typeof body.captureSessionId === "string" ? body.captureSessionId.trim() : "";
    if (rawSessionId && !z.uuid().safeParse(rawSessionId).success) {
      throw new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
        { path: "captureSessionId", message: "Invalid UUID." },
      ]);
    }

    const subtitleImport = await service.upload({
      bytes: new Uint8Array(await file.arrayBuffer()),
      originalFilename: file.name || null,
      captureSessionId: rawSessionId || null,
    });
    return context.json({ import: subtitleImport }, 201);
  });

  routes.get("/:importId", zValidator("param", subtitleImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({ import: await service.get(context.req.valid("param").importId) });
  });

  routes.post("/:importId/cancel", zValidator("param", subtitleImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({ import: await service.cancel(context.req.valid("param").importId) });
  });

  return routes;
}

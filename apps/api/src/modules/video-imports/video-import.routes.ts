import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import { MAX_SUBTITLE_FILE_BYTES } from "../subtitle-imports/subtitle-parser";
import type { VideoImportService } from "./video-import.service";
import {
  cancelVideoImportSchema,
  createVideoImportFormSchema,
  videoFileTracksQuerySchema,
  videoImportIdSchema,
  videoImportListQuerySchema,
} from "./video-import.schemas";

const MAX_VIDEO_IMPORT_UPLOAD_BYTES = MAX_SUBTITLE_FILE_BYTES + 1024 * 1024;

export function createVideoFileRoutes(service: VideoImportService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);

  routes.get("/", async (context) => {
    return context.json({ files: await service.listFiles() });
  });

  routes.get("/tracks", zValidator("query", videoFileTracksQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const { filename } = context.req.valid("query");
    return context.json({ video: await service.inspect(filename) });
  });

  return routes;
}

export function createVideoImportRoutes(service: VideoImportService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSession);

  routes.get("/", zValidator("query", videoImportListQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    const userId = context.get("user")?.id;
    return context.json({
      imports: await service.list({
        ...(query.captureSessionId ? { captureSessionId: query.captureSessionId } : {}),
        ...(userId ? { userId } : {}),
      }),
    });
  });

  routes.post("/", bodyLimit({
    maxSize: MAX_VIDEO_IMPORT_UPLOAD_BYTES,
    onError: () => {
      throw new AppError("SUBTITLE_FILE_TOO_LARGE", "The subtitle file exceeds the size limit.", 413);
    },
  }), async (context) => {
    let body: Record<string, string | File>;
    try {
      body = await context.req.parseBody({ all: false });
    } catch {
      throw new AppError("INVALID_MULTIPART_BODY", "A multipart video import is required.", 400);
    }

    const raw = {
      filename: stringField(body.filename),
      captureSessionId: optionalString(body.captureSessionId),
      sourceTitle: optionalString(body.sourceTitle),
      subtitleSource: stringField(body.subtitleSource),
      trackIndex: optionalString(body.trackIndex),
      offsetMs: optionalString(body.offsetMs),
      burnSubtitle: optionalString(body.burnSubtitle),
    };
    const parsed = createVideoImportFormSchema.safeParse(withoutUndefined(raw));
    if (!parsed.success) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Request contains invalid fields.",
        400,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const srt = body.srt;
    if (parsed.data.subtitleSource === "upload" && !(srt instanceof File)) {
      throw new AppError("SUBTITLE_FILE_REQUIRED", "An SRT file is required for this import.", 400);
    }

    const subtitleImport = await service.create({
      filename: parsed.data.filename,
      userId: context.get("user")?.id ?? null,
      captureSessionId: parsed.data.captureSessionId ?? null,
      sourceTitle: parsed.data.sourceTitle ?? null,
      subtitleSource: parsed.data.subtitleSource,
      trackIndex: parsed.data.trackIndex ?? null,
      offsetMs: parsed.data.offsetMs ?? 0,
      burnSubtitle: parsed.data.burnSubtitle === undefined ? true : parsed.data.burnSubtitle === "true",
      srt: srt instanceof File
        ? {
            bytes: new Uint8Array(await srt.arrayBuffer()),
            originalFilename: srt.name || null,
          }
        : null,
    });
    return context.json({ import: subtitleImport }, 201);
  });

  routes.get("/:importId", zValidator("param", videoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({ import: await service.get(context.req.valid("param").importId) });
  });

  routes.post("/:importId/cancel", zValidator("param", videoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const body = await context.req.json().catch(() => ({}));
    const parsed = cancelVideoImportSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Request contains invalid fields.",
        400,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }
    return context.json({
      import: await service.cancel(context.req.valid("param").importId, parsed.data),
    });
  });

  routes.post("/:importId/retry", zValidator("param", videoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({ import: await service.retry(context.req.valid("param").importId) });
  });

  routes.post("/:importId/run", zValidator("param", videoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({ import: await service.requestRun(context.req.valid("param").importId) });
  });

  return routes;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function withoutUndefined(input: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

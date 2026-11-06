import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { AppError, UnauthorizedError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSessionOrApiKeyScope } from "../auth/auth.middleware";
import { MAX_SUBTITLE_FILE_BYTES } from "../subtitle-imports/subtitle-parser";
import { cancelVideoImportSchema } from "./video-import.schemas";
import {
  createRemoteVideoImportFormSchema,
  remoteCueFailureSchema,
  remoteCueListQuerySchema,
  remoteVideoCueSchema,
  remoteVideoImportIdSchema,
} from "./video-import.remote.schemas";
import { MAX_REMOTE_FRAME_BYTES, type VideoImportService } from "./video-import.service";

const MAX_REMOTE_CREATE_BYTES = MAX_SUBTITLE_FILE_BYTES + 1024 * 1024;
const REMOTE_SCOPE = "video_import";

/**
 * The Termux client's API. Everything here is scoped to the API key's owner,
 * and the film itself never reaches the server: only subtitle cues and the
 * frames the phone extracted.
 */
export function createRemoteVideoImportRoutes(service: VideoImportService) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireSessionOrApiKeyScope(REMOTE_SCOPE));

  routes.post("/", bodyLimit({
    maxSize: MAX_REMOTE_CREATE_BYTES,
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
      clientRequestId: stringField(body.clientRequestId),
      filename: stringField(body.filename),
      sourceSizeBytes: stringField(body.sourceSizeBytes),
      deviceName: stringField(body.deviceName),
      sourceTitle: optionalString(body.sourceTitle),
      captureSessionId: optionalString(body.captureSessionId),
      offsetMs: optionalString(body.offsetMs),
      burnSubtitle: optionalString(body.burnSubtitle),
      subtitleTrackIndex: optionalString(body.subtitleTrackIndex),
      subtitleLanguage: optionalString(body.subtitleLanguage),
    };
    const parsed = createRemoteVideoImportFormSchema.safeParse(withoutUndefined(raw));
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
    if (!(srt instanceof File)) {
      throw new AppError("SUBTITLE_FILE_REQUIRED", "An SRT file is required for this import.", 400);
    }

    const created = await service.createRemote({
      userId: requireUser(context).id,
      clientRequestId: parsed.data.clientRequestId,
      filename: parsed.data.filename,
      sourceSizeBytes: parsed.data.sourceSizeBytes,
      sourceTitle: parsed.data.sourceTitle ?? null,
      captureSessionId: parsed.data.captureSessionId ?? null,
      deviceName: parsed.data.deviceName,
      offsetMs: parsed.data.offsetMs ?? 0,
      burnSubtitle: parsed.data.burnSubtitle === undefined ? true : parsed.data.burnSubtitle === "true",
      subtitleTrackIndex: parsed.data.subtitleTrackIndex ?? null,
      subtitleLanguage: parsed.data.subtitleLanguage ?? null,
      subtitleFilename: srt.name || null,
      srt: new Uint8Array(await srt.arrayBuffer()),
    });
    return context.json({ import: created }, 201);
  });

  routes.get("/:importId", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({
      import: await service.getRemote(requireUser(context).id, context.req.valid("param").importId),
    });
  });

  routes.post("/:importId/start", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({
      import: await service.startRemote(requireUser(context).id, context.req.valid("param").importId),
    });
  });

  routes.get("/:importId/cues", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), zValidator("query", remoteCueListQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    const page = await service.listRemoteCues(
      requireUser(context).id,
      context.req.valid("param").importId,
      {
        status: query.status,
        afterPosition: query.afterPosition,
        limit: query.limit,
      },
    );
    return context.json(page);
  });

  routes.post("/:importId/cues/:cueId/frame", bodyLimit({
    maxSize: MAX_REMOTE_FRAME_BYTES,
    onError: () => {
      throw new AppError("VIDEO_FRAME_TOO_LARGE", "The frame exceeds the 8 MB limit.", 413);
    },
  }), zValidator("param", remoteVideoCueSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const contentType = context.req.header("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (contentType && contentType !== "image/webp") {
      throw new AppError("VIDEO_FRAME_TYPE_UNSUPPORTED", "Frames must be WebP images.", 400);
    }
    const { importId, cueId } = context.req.valid("param");
    const result = await service.recordRemoteFrame({
      userId: requireUser(context).id,
      importId,
      cueId,
      bytes: new Uint8Array(await context.req.arrayBuffer()),
    });
    return context.json(result);
  });

  routes.post("/:importId/cues/:cueId/fail", zValidator("param", remoteVideoCueSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), zValidator("json", remoteCueFailureSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const { importId, cueId } = context.req.valid("param");
    return context.json({
      import: await service.failRemoteCue(
        requireUser(context).id,
        importId,
        cueId,
        context.req.valid("json").message,
      ),
    });
  });

  routes.post("/:importId/complete", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({
      import: await service.completeRemote(requireUser(context).id, context.req.valid("param").importId),
    });
  });

  routes.post("/:importId/cancel", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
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
      import: await service.cancelRemote(
        requireUser(context).id,
        context.req.valid("param").importId,
        parsed.data,
      ),
    });
  });

  routes.post("/:importId/retry", zValidator("param", remoteVideoImportIdSchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    return context.json({
      import: await service.retryRemote(requireUser(context).id, context.req.valid("param").importId),
    });
  });

  return routes;
}

function requireUser(context: Context<{ Variables: AppVariables }>) {
  const user = context.get("user");
  if (!user) throw new UnauthorizedError();
  return user;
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

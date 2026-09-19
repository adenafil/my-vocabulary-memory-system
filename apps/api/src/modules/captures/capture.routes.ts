import { Hono } from "hono";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { requireSession } from "../auth/auth.middleware";
import type { CaptureService } from "./capture.service";

export function createCaptureRoutes(captureService: CaptureService) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.post("/", requireSession, async (context) => {
    let body: Record<string, string | File>;
    try {
      body = await context.req.parseBody({ all: false });
    } catch {
      throw new AppError("INVALID_MULTIPART_BODY", "A multipart image upload is required.", 400);
    }
    const image = body.image;
    if (!(image instanceof File)) {
      throw new AppError("IMAGE_REQUIRED", "The image field is required.", 400);
    }

    const capture = await captureService.upload({
      bytes: new Uint8Array(await image.arrayBuffer()),
      contentType: image.type,
      originalFilename: image.name || null,
    });

    return context.json(
      {
        capture: {
          id: capture.id,
          status: capture.status,
          mimeType: capture.mimeType,
          byteSize: capture.byteSize,
          width: capture.width,
          height: capture.height,
          uploadedAt: capture.uploadedAt,
        },
      },
      201,
    );
  });

  return routes;
}

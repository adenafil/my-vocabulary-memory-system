import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { AppError } from "../../http/errors";
import type { AppVariables } from "../../http/request-context";
import { validationErrorResponse } from "../../http/validation";
import { requireSession } from "../auth/auth.middleware";
import type { CaptureService, CaptureUpload } from "./capture.service";
import type { OcrService } from "./ocr.service";
import { bulkDeleteCapturesSchema, captureCountsQuerySchema, captureFrameParamsSchema, captureIdSchema, captureListQuerySchema, captureThreadItemParamsSchema, captureUploadMetadataSchema, createTextBatchSchema, createTextCaptureSchema, exploreQuerySchema, extractCaptureTextSchema, mergeCaptureFramesSchema, requestCaptureFramesSchema, saveCaptureThreadSchema, setCaptureSessionSchema, subtitleContextQuerySchema, updateCaptureSchema } from "./capture.schemas";

async function parseImageMultipart(context: Context<{ Variables: AppVariables }>): Promise<{
  upload: CaptureUpload;
  uploadBatchId: string | null;
  batchPosition: number | null;
}> {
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
  const metadata = captureUploadMetadataSchema.safeParse({
    uploadBatchId: typeof body.uploadBatchId === "string" && body.uploadBatchId ? body.uploadBatchId : undefined,
    batchPosition: typeof body.batchPosition === "string" && body.batchPosition ? body.batchPosition : undefined,
    pdfPageNumber: typeof body.pdfPageNumber === "string" && body.pdfPageNumber ? body.pdfPageNumber : undefined,
    pdfPageCount: typeof body.pdfPageCount === "string" && body.pdfPageCount ? body.pdfPageCount : undefined,
    pdfDocumentName: typeof body.pdfDocumentName === "string" && body.pdfDocumentName ? body.pdfDocumentName : undefined,
    pdfPageText: typeof body.pdfPageText === "string" ? body.pdfPageText : undefined,
    pdfTextSpans: typeof body.pdfTextSpans === "string" && body.pdfTextSpans ? body.pdfTextSpans : undefined,
  });
  if (!metadata.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Request contains invalid fields.",
      400,
      metadata.error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })),
    );
  }

  return {
    upload: {
      bytes: new Uint8Array(await image.arrayBuffer()),
      contentType: image.type,
      originalFilename: image.name || null,
      uploadBatchId: metadata.data.uploadBatchId ?? null,
      batchPosition: metadata.data.batchPosition ?? null,
      ...(metadata.data.pdfPageNumber !== undefined ? {
        pdf: {
          pageNumber: metadata.data.pdfPageNumber,
          pageCount: metadata.data.pdfPageCount!,
          documentName: metadata.data.pdfDocumentName!,
          pageText: metadata.data.pdfPageText!,
          textSpans: metadata.data.pdfTextSpans!,
        },
      } : {}),
    },
    uploadBatchId: metadata.data.uploadBatchId ?? null,
    batchPosition: metadata.data.batchPosition ?? null,
  };
}

function uploadSummary(result: {
  id: string;
  status: string;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  uploadedAt: Date;
}) {
  return {
    id: result.id,
    status: result.status,
    mimeType: result.mimeType,
    byteSize: result.byteSize,
    width: result.width,
    height: result.height,
    uploadedAt: result.uploadedAt,
  };
}

export function createCaptureRoutes(captureService: CaptureService, ocrService?: OcrService) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.get("/explore", requireSession, zValidator("query", exploreQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await captureService.explore({ limit: query.limit, sort: query.sort, ...(query.seed ? { seed: query.seed } : {}), ...(query.cursor ? { cursor: query.cursor } : {}) }));
  });

  routes.get("/", requireSession, zValidator("query", captureListQuerySchema, (result, context) => {
    if (!result.success) return validationErrorResponse(result, context as never);
  }), async (context) => {
    const query = context.req.valid("query");
    return context.json(await captureService.list({ status: query.status, limit: query.limit, ...(query.cursor ? { cursor: query.cursor } : {}), ...(query.captureSessionId !== undefined ? { captureSessionId: query.captureSessionId === "none" ? null : query.captureSessionId } : {}), sort: query.sort, ...(query.seed ? { seed: query.seed } : {}), ...(query.query ? { query: query.query } : {}) }));
  });

  routes.patch("/session", requireSession, zValidator("json", setCaptureSessionSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    return context.json(await captureService.setSession(input.captureIds, input.captureSessionId, input.sourceStrategy));
  });

  routes.post("/bulk-delete", requireSession, zValidator("json", bulkDeleteCapturesSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    return context.json(await captureService.deleteMany(context.req.valid("json").captureIds));
  });

  routes.post("/frames", requireSession, zValidator("json", requestCaptureFramesSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    return context.json(await captureService.requestFrames(context.req.valid("json").captureIds), 202);
  });

  routes.post("/text", requireSession, zValidator("json", createTextCaptureSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    const result = await captureService.createText(input);
    return context.json(result, result.duplicate ? 200 : 201);
  });

  routes.post("/text/batch", requireSession, zValidator("json", createTextBatchSchema, (result, context) => { if (!result.success) return validationErrorResponse(result, context as never); }), async (context) => {
    const input = context.req.valid("json");
    const result = await captureService.createTextBatch(input);
    return context.json(result, result.createdCount > 0 ? 201 : 200);
  });

  routes.patch(
    "/:captureId",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    zValidator("json", updateCaptureSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const input = context.req.valid("json");
      const update = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      ) as Parameters<CaptureService["update"]>[1];
      if (input.encounteredAt !== undefined) {
        update.encounteredAt = input.encounteredAt ? new Date(input.encounteredAt) : null;
      }
      return context.json({
        capture: await captureService.update(context.req.valid("param").captureId, update),
      });
    },
  );

  routes.get(
    "/counts",
    requireSession,
    zValidator("query", captureCountsQuerySchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => {
      const query = context.req.valid("query");
      return context.json(await captureService.counts(
        query.captureSessionId === undefined && query.query === undefined
          ? undefined
          : {
            ...(query.captureSessionId !== undefined ? { captureSessionId: query.captureSessionId === "none" ? null : query.captureSessionId } : {}),
            ...(query.query ? { query: query.query } : {}),
          },
      ));
    },
  );

  routes.post(
    "/:captureId/frame",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    async (context) => {
      return context.json({
        capture: await captureService.requestFrame(context.req.valid("param").captureId),
      }, 202);
    },
  );

  routes.post(
    "/:captureId/ocr",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    zValidator("json", extractCaptureTextSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    async (context) => {
      if (!ocrService) {
        throw new AppError("OCR_UNAVAILABLE", "Text extraction is not available.", 503);
      }
      const input = context.req.valid("json");
      return context.json(await ocrService.extract(context.req.valid("param").captureId, input.region, input.lang));
    },
  );

  routes.get(
    "/:captureId/image",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => {
      const image = await captureService.getImage(context.req.valid("param").captureId);
      return new Response(Uint8Array.from(image.bytes).buffer, {
        status: 200,
        headers: {
          "content-type": image.contentType,
          "content-length": String(image.bytes.byteLength),
          "content-disposition": `inline; filename="${image.filename}"`,
          "cache-control": "private, max-age=60",
        },
      });
    },
  );

  routes.put(
    "/:captureId/image",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => {
      const { upload } = await parseImageMultipart(context);
      const result = await captureService.replaceImage(context.req.valid("param").captureId, upload);
      return context.json({ capture: uploadSummary(result), duplicate: result.duplicate });
    },
  );

  routes.delete(
    "/:captureId/content",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(
      await captureService.clearContent(context.req.valid("param").captureId),
    ),
  );

  routes.get(
    "/:captureId/frames/:frameId/image",
    requireSession,
    zValidator("param", captureFrameParamsSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => {
      const { captureId, frameId } = context.req.valid("param");
      const image = await captureService.getFrameImage(captureId, frameId);
      return new Response(Uint8Array.from(image.bytes).buffer, {
        status: 200,
        headers: {
          "content-type": image.contentType,
          "content-length": String(image.bytes.byteLength),
          "content-disposition": `inline; filename="${image.filename}"`,
          "cache-control": "private, max-age=60",
        },
      });
    },
  );

  routes.post(
    "/:captureId/merge",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    zValidator("json", mergeCaptureFramesSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    async (context) => context.json(await captureService.mergeFrames(
      context.req.valid("param").captureId,
      context.req.valid("json").sourceCaptureIds,
    )),
  );

  routes.post(
    "/:captureId/split",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(result, context as unknown as Context<{ Variables: AppVariables }>);
      }
    }),
    async (context) => context.json(await captureService.splitFrames(context.req.valid("param").captureId)),
  );

  routes.get(
    "/:captureId/subtitle-context",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    zValidator("query", subtitleContextQuerySchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => context.json(await captureService.getSubtitleContext(
      context.req.valid("param").captureId,
      context.req.valid("query").limit,
    )),
  );

  routes.get(
    "/:captureId",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) {
        return validationErrorResponse(
          result,
          context as unknown as Context<{ Variables: AppVariables }>,
        );
      }
    }),
    async (context) => context.json({ capture: await captureService.getById(context.req.valid("param").captureId) }),
  );

  routes.put(
    "/:captureId/thread",
    requireSession,
    zValidator("param", captureIdSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    zValidator("json", saveCaptureThreadSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => context.json(await captureService.saveThread(
      context.req.valid("param").captureId,
      context.req.valid("json").items,
    )),
  );

  routes.delete(
    "/:captureId/thread/:itemId",
    requireSession,
    zValidator("param", captureThreadItemParamsSchema, (result, context) => {
      if (!result.success) return validationErrorResponse(result, context as never);
    }),
    async (context) => {
      const { captureId, itemId } = context.req.valid("param");
      return context.json(await captureService.deleteThreadItem(captureId, itemId));
    },
  );

  routes.delete("/:captureId", requireSession, zValidator("param", captureIdSchema), async (context) => {
    await captureService.deleteMany([context.req.valid("param").captureId]);
    return context.body(null, 204);
  });

  routes.post("/", requireSession, async (context) => {
    const { upload } = await parseImageMultipart(context);
    const result = await captureService.upload(upload);
    return context.json(
      {
        capture: uploadSummary(result),
        duplicate: result.duplicate,
      },
      result.duplicate ? 200 : 201,
    );
  });

  return routes;
}

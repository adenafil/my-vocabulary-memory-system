import { z } from "zod";
import { captureStatusValues } from "../../db/schema";
import { DEFAULT_SUBTITLE_CONTEXT_LIMIT, MAX_MERGE_SOURCE_CAPTURES, MAX_SUBTITLE_CONTEXT_LIMIT } from "./capture-merge";
import { CAPTURE_SEARCH_MAX_LENGTH } from "./capture-search";
import { MAX_THREAD_ITEMS, MAX_THREAD_ITEM_CHARS } from "./capture-thread";
import { ocrLanguages } from "./ocr.service";

export const captureListQuerySchema = z.strictObject({
  status: z.enum(captureStatusValues).default("inbox"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
  sort: z.enum(["default", "oldest", "newest", "random"]).default("default"),
  seed: z.string().trim().min(1).max(100).optional(),
  query: z.string().trim().min(1).max(CAPTURE_SEARCH_MAX_LENGTH).optional(),
});

export const captureIdSchema = z.strictObject({
  captureId: z.uuid(),
});

export const requestCaptureFramesSchema = z.strictObject({
  captureIds: z.array(z.uuid()).min(1, "Choose at least one capture.").max(50),
});

export const captureFrameParamsSchema = z.strictObject({
  captureId: z.uuid(),
  frameId: z.uuid(),
});

export const captureThreadItemParamsSchema = z.strictObject({
  captureId: z.uuid(),
  itemId: z.uuid(),
});

const threadItemSchema = z.strictObject({
  id: z.uuid().optional(),
  text: z.string().trim().min(1, "Paragraph text is required.").max(MAX_THREAD_ITEM_CHARS),
  translation: z.string().trim().max(10_000).nullable().optional(),
  startOffset: z.number().int().min(0).nullable().optional(),
  endOffset: z.number().int().min(0).nullable().optional(),
}).superRefine((item, context) => {
  const hasStart = item.startOffset !== undefined && item.startOffset !== null;
  const hasEnd = item.endOffset !== undefined && item.endOffset !== null;
  if (hasStart !== hasEnd) {
    context.addIssue({
      code: "custom",
      path: ["startOffset"],
      message: "Send start and end offsets together.",
    });
  } else if (hasStart && hasEnd && item.endOffset! < item.startOffset!) {
    context.addIssue({
      code: "custom",
      path: ["endOffset"],
      message: "The paragraph end must not precede its start.",
    });
  }
});

export const saveCaptureThreadSchema = z.strictObject({
  items: z.array(threadItemSchema).max(MAX_THREAD_ITEMS),
}).superRefine((input, context) => {
  const ids = new Set<string>();
  input.items.forEach((item, index) => {
    if (!item.id) return;
    if (ids.has(item.id)) {
      context.addIssue({
        code: "custom",
        path: ["items", index, "id"],
        message: "Each paragraph id must be unique.",
      });
    }
    ids.add(item.id);
  });
});

export const mergeCaptureFramesSchema = z.strictObject({
  sourceCaptureIds: z.array(z.uuid()).min(1, "Choose at least one frame.").max(MAX_MERGE_SOURCE_CAPTURES),
});

export const subtitleContextQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(MAX_SUBTITLE_CONTEXT_LIMIT).default(DEFAULT_SUBTITLE_CONTEXT_LIMIT),
});

export const captureCountsQuerySchema = z.strictObject({
  captureSessionId: z.union([z.uuid(), z.literal("none")]).optional(),
  query: z.string().trim().min(1).max(CAPTURE_SEARCH_MAX_LENGTH).optional(),
});

export const exploreQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(30).default(12),
  cursor: z.string().min(1).optional(),
  sort: z.enum(["random", "oldest", "newest"]).default("newest"),
  seed: z.string().trim().min(1).max(100).optional(),
}).refine(input => input.sort !== "random" || input.seed !== undefined, {
  path: ["seed"],
  message: "A seed is required for random order.",
});

const nullableText = z.string().trim().max(10_000).nullable();

export const MAX_TEXT_BATCH_CHARS = 50_000;
export const MAX_TEXT_BATCH_CARDS = 200;
export const MAX_TEXT_CARD_CHARS = 10_000;

export const createTextCaptureSchema = z.strictObject({
  textContent: z.string().trim().min(1, "Text content is required.").max(MAX_TEXT_CARD_CHARS),
  sourceType: z.string().trim().max(100).nullable().optional(),
  sourceTitle: z.string().trim().max(500).nullable().optional(),
  sourceUrl: z.url().max(2_000).nullable().optional(),
  captureSessionId: z.uuid().nullable().optional(),
  clientRequestId: z.uuid().nullable().optional(),
});

const createTextBatchChunkSchema = z.strictObject({
  id: z.uuid(),
  position: z.number().int().min(0).max(MAX_TEXT_BATCH_CARDS - 1),
  textContent: z.string().trim().min(1, "Text content is required.").max(MAX_TEXT_CARD_CHARS),
});

export const createTextBatchSchema = z.strictObject({
  batchId: z.uuid(),
  chunks: z.array(createTextBatchChunkSchema).min(1, "At least one card is required.").max(MAX_TEXT_BATCH_CARDS),
  sourceType: z.string().trim().max(100).nullable().optional(),
  sourceTitle: z.string().trim().max(500).nullable().optional(),
  sourceUrl: z.url().max(2_000).nullable().optional(),
  captureSessionId: z.uuid().nullable().optional(),
}).superRefine((input, context) => {
  const ids = new Set<string>();
  const positions = new Set<number>();
  let totalCharacters = 0;
  input.chunks.forEach((chunk, index) => {
    if (ids.has(chunk.id)) {
      context.addIssue({
        code: "custom",
        message: "Each card must have a unique id.",
        path: ["chunks", index, "id"],
      });
    }
    ids.add(chunk.id);
    if (positions.has(chunk.position)) {
      context.addIssue({
        code: "custom",
        message: "Each card must have a unique position.",
        path: ["chunks", index, "position"],
      });
    }
    positions.add(chunk.position);
    totalCharacters += chunk.textContent.length;
  });
  if (totalCharacters > MAX_TEXT_BATCH_CHARS) {
    context.addIssue({
      code: "custom",
      message: `Split up to ${MAX_TEXT_BATCH_CHARS.toLocaleString("en-US")} characters at a time.`,
      path: ["chunks"],
    });
  }
});

const subtitleTimeMs = z.number().int().min(0).max(2_147_483_647);

export const updateCaptureSchema = z
  .strictObject({
    status: z.enum(captureStatusValues).optional(),
    textContent: nullableText.optional(),
    contextText: nullableText.optional(),
    translation: nullableText.optional(),
    personalNote: nullableText.optional(),
    sourceType: z.string().trim().max(100).nullable().optional(),
    sourceTitle: z.string().trim().max(500).nullable().optional(),
    sourceDetail: z.string().trim().max(1_000).nullable().optional(),
    sourceUrl: z.url().max(2_000).nullable().optional(),
    encounteredAt: z.iso.datetime({ offset: true }).nullable().optional(),
    subtitleStartMs: subtitleTimeMs.optional(),
    subtitleEndMs: subtitleTimeMs.optional(),
  })
  .refine((input) => (input.subtitleStartMs === undefined) === (input.subtitleEndMs === undefined), {
    path: ["subtitleStartMs"],
    message: "Send the cue start and end together.",
  })
  .refine(
    (input) => input.subtitleStartMs === undefined
      || input.subtitleEndMs === undefined
      || input.subtitleEndMs > input.subtitleStartMs,
    {
      path: ["subtitleEndMs"],
      message: "The cue end must be after its start.",
    },
  )
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required.",
  });

export const setCaptureSessionSchema = z.strictObject({
  captureIds: z.array(z.uuid()).min(1).max(200),
  captureSessionId: z.uuid().nullable(),
  sourceStrategy: z.enum(["adopt_destination", "preserve_current"]),
});

export const bulkDeleteCapturesSchema = z.strictObject({ captureIds: z.array(z.uuid()).min(1).max(200) });

const pdfTextSpanSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
  text: z.string().max(2_000),
}).superRefine((span, context) => {
  if (span.x + span.width > 1 + 1e-6) {
    context.addIssue({ code: "custom", path: ["x"], message: "The span must fit inside the page." });
  }
  if (span.y + span.height > 1 + 1e-6) {
    context.addIssue({ code: "custom", path: ["y"], message: "The span must fit inside the page." });
  }
});

export const captureUploadMetadataSchema = z.strictObject({
  uploadBatchId: z.uuid().optional(),
  batchPosition: z.string().regex(/^(0|[1-9]\d*)$/, "Batch position must be a non-negative integer.").transform(Number).pipe(z.number().int().max(199)).optional(),
  pdfPageNumber: z.string().regex(/^(0|[1-9]\d*)$/, "PDF page number must be a positive integer.").transform(Number).pipe(z.number().int().min(1).max(1_000_000)).optional(),
  pdfPageCount: z.string().regex(/^(0|[1-9]\d*)$/, "PDF page count must be a positive integer.").transform(Number).pipe(z.number().int().min(1).max(1_000_000)).optional(),
  pdfDocumentName: z.string().trim().min(1).max(500).optional(),
  pdfPageText: z.string().max(100_000).optional(),
  pdfTextSpans: z.string().max(2_000_000).transform((value, context) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: "custom", message: "PDF text spans must be valid JSON." });
      return [];
    }
  }).pipe(z.array(pdfTextSpanSchema).max(10_000)).optional(),
}).refine(
  input => (input.uploadBatchId === undefined) === (input.batchPosition === undefined),
  { message: "Upload batch id and position must be provided together." },
).superRefine((input, context) => {
  const pdfValues = [input.pdfPageNumber, input.pdfPageCount, input.pdfDocumentName, input.pdfPageText, input.pdfTextSpans];
  const present = pdfValues.filter(value => value !== undefined).length;
  if (present === 0) return;
  if (present < pdfValues.length) {
    context.addIssue({ code: "custom", message: "PDF page metadata must be sent together." });
    return;
  }
  if (input.pdfPageNumber !== undefined && input.pdfPageCount !== undefined && input.pdfPageNumber > input.pdfPageCount) {
    context.addIssue({ code: "custom", path: ["pdfPageNumber"], message: "PDF page number must not exceed the page count." });
  }
});

const ocrRegionSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
});

// Allow float noise in x + width while keeping the crop inside the image.
const CROP_SUM_TOLERANCE = 1e-6;

export const extractCaptureTextSchema = z.strictObject({
  region: ocrRegionSchema,
  lang: z.enum(ocrLanguages).default("eng"),
}).refine(
  input => input.region.x + input.region.width <= 1 + CROP_SUM_TOLERANCE
    && input.region.y + input.region.height <= 1 + CROP_SUM_TOLERANCE,
  { path: ["region"], message: "The crop region must fit inside the image." },
);

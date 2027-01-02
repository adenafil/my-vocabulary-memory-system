import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  captureFrameStatusEnum,
  captureFrameStatusValues,
  captureKindEnum,
  captureKindValues,
  captureStatusEnum,
  captureStatusValues,
  contextSourceEnum,
  contextSourceValues,
  ocrStatusEnum,
  ocrStatusValues,
} from "./enums";
import { captureSessions, captureUploadBatches } from "./capture-sessions";

/**
 * Bun SQL already encodes JS objects and arrays for `jsonb` parameters.
 * Drizzle's built-in `jsonb` type stringifies them first, which PostgreSQL
 * then stores as a JSON string instead of the object/array itself — that
 * breaks `jsonb_typeof(...) = 'array'` checks and legacy merge snapshots.
 * Passing values through untouched stores the real structure; reads still
 * parse older stringified rows back into objects.
 */
const jsonbValue = customType<{ data: unknown; driverData: unknown }>({
  dataType: () => "jsonb",
  toDriver: (value) => value,
  fromDriver: (value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  },
});

/** One selectable text run on a rendered PDF page, in page fractions (0–1). */
export type PdfTextSpan = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

export const captures = pgTable(
  "captures",
  {
    id: uuid("id").primaryKey(),
    captureSessionId: uuid("capture_session_id").references(() => captureSessions.id, { onDelete: "set null" }),
    uploadBatchId: uuid("upload_batch_id").references(() => captureUploadBatches.id, { onDelete: "set null" }),
    batchPosition: integer("batch_position"),
    status: captureStatusEnum("status").notNull().default("inbox"),
    kind: captureKindEnum("capture_kind").notNull().default("image"),
    textContent: text("text_content"),
    /** On-demand still generation state for a timestamp-only YouTube moment. */
    frameStatus: captureFrameStatusEnum("frame_status"),
    frameRequestedAt: timestamp("frame_requested_at", { withTimezone: true }),
    frameAttemptedAt: timestamp("frame_attempted_at", { withTimezone: true }),
    /** Fences completion updates so only the worker holding the current attempt can finish it. */
    frameAttemptId: uuid("frame_attempt_id"),
    frameError: text("frame_error"),
    subtitleStartMs: integer("subtitle_start_ms"),
    subtitleEndMs: integer("subtitle_end_ms"),
    objectKey: text("object_key"),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type"),
    byteSize: bigint("byte_size", { mode: "number" }),
    width: integer("width"),
    height: integer("height"),
    /** PDF imports only: 1-based page rendered into this image capture. */
    pdfPageNumber: integer("pdf_page_number"),
    /** PDF imports only: total pages in the source document. */
    pdfPageCount: integer("pdf_page_count"),
    /** PDF imports only: PDF title, or the filename when the PDF has none. */
    pdfDocumentName: text("pdf_document_name"),
    /** PDF imports only: the page's own text layer, joined line by line. */
    pdfPageText: text("pdf_page_text"),
    /** PDF imports only: selectable text runs with normalized page boxes. */
    pdfTextSpans: jsonbValue("pdf_text_spans").$type<PdfTextSpan[]>(),
    mediaVersion: integer("media_version").notNull().default(1),
    contentHash: text("content_hash"),
    contextText: text("context_text"),
    contextSource: contextSourceEnum("context_source"),
    ocrStatus: ocrStatusEnum("ocr_status").notNull().default("pending"),
    ocrText: text("ocr_text"),
    ocrConfidence: integer("ocr_confidence"),
    ocrWeakWords: integer("ocr_weak_words"),
    ocrAttemptedAt: timestamp("ocr_attempted_at", { withTimezone: true }),
    translation: text("translation"),
    personalNote: text("personal_note"),
    sourceType: text("source_type"),
    sourceTitle: text("source_title"),
    sourceDetail: text("source_detail"),
    sourceUrl: text("source_url"),
    encounteredAt: timestamp("encountered_at", { withTimezone: true }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    curatedAt: timestamp("curated_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Image and text captures may have their content cleared in place: the
    // capture row, metadata, and encounters stay while its object/text is null.
    check("captures_kind_check", sql`(${table.kind} = 'image' AND ${table.textContent} IS NULL) OR (${table.kind} = 'text' AND ${table.objectKey} IS NULL) OR (${table.kind} = 'moment' AND ${table.textContent} IS NULL AND ${table.objectKey} IS NULL)`),
    check(
      "captures_frame_status_check",
      sql`${table.frameStatus} IS NULL OR ${table.kind} = 'moment'`,
    ),
    check(
      "captures_subtitle_range_check",
      sql`(${table.subtitleStartMs} IS NULL AND ${table.subtitleEndMs} IS NULL) OR (${table.subtitleStartMs} >= 0 AND ${table.subtitleEndMs} >= ${table.subtitleStartMs})`,
    ),
    // PDF page metadata is all-or-nothing and only ever rides on the rendered
    // page image; ordinary captures carry none of it.
    check(
      "captures_pdf_page_check",
      sql`(${table.pdfPageNumber} IS NULL AND ${table.pdfPageCount} IS NULL AND ${table.pdfDocumentName} IS NULL AND ${table.pdfPageText} IS NULL AND ${table.pdfTextSpans} IS NULL) OR (${table.kind} = 'image' AND ${table.pdfPageNumber} >= 1 AND ${table.pdfPageCount} >= ${table.pdfPageNumber} AND btrim(${table.pdfDocumentName}) <> '' AND jsonb_typeof(${table.pdfTextSpans}) = 'array')`,
    ),
    uniqueIndex("captures_object_key_unique").on(table.objectKey),
    uniqueIndex("captures_content_hash_unique").on(table.contentHash),
    index("captures_status_idx").on(table.status),
    index("captures_uploaded_at_idx").on(table.uploadedAt),
    index("captures_encountered_at_idx").on(table.encounteredAt),
    index("captures_context_text_trgm_idx").using("gin", table.contextText.op("gin_trgm_ops")),
    index("captures_ocr_status_idx").on(table.ocrStatus, table.uploadedAt, table.id),
    index("captures_text_content_trgm_idx").using("gin", table.textContent.op("gin_trgm_ops")),
    index("captures_session_id_idx").on(table.captureSessionId),
    index("captures_media_version_idx").on(table.mediaVersion),
    index("captures_frame_status_requested_idx").on(table.frameStatus, table.frameRequestedAt),
    uniqueIndex("captures_upload_batch_position_unique").on(table.uploadBatchId, table.batchPosition),
  ],
);

/**
 * Additional frames folded into one merged Capture. The primary frame keeps
 * its image on `captures.object_key`; this table mirrors every frame,
 * including the primary one, so a split can restore each source exactly.
 * Source captures are deleted by a merge, but their object keys live on here
 * until the merge is reversed or the merged Capture is deleted.
 *
 * Timestamp-only moments can be merged before a still exists. Their rows keep
 * the subtitle metadata but leave every media column null, so encounters still
 * map to the cue they came from and a later split can restore the moments.
 */
export const captureMedia = pgTable(
  "capture_media",
  {
    id: uuid("id").primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    /** The original Capture row id. Split recreates the row with this id. */
    sourceCaptureId: uuid("source_capture_id").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    objectKey: text("object_key"),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type"),
    byteSize: bigint("byte_size", { mode: "number" }),
    width: integer("width"),
    height: integer("height"),
    mediaVersion: integer("media_version").notNull().default(1),
    subtitleStartMs: integer("subtitle_start_ms"),
    subtitleEndMs: integer("subtitle_end_ms"),
    contextText: text("context_text"),
    sourceUrl: text("source_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("capture_media_source_capture_unique").on(table.sourceCaptureId),
    uniqueIndex("capture_media_object_key_unique").on(table.objectKey),
    uniqueIndex("capture_media_capture_primary_unique")
      .on(table.captureId)
      .where(sql`${table.isPrimary}`),
    index("capture_media_capture_start_idx").on(table.captureId, table.subtitleStartMs, table.id),
    check("capture_media_byte_size_check", sql`${table.byteSize} >= 0`),
    check(
      "capture_media_media_fields_check",
      sql`(${table.objectKey} IS NULL AND ${table.mimeType} IS NULL AND ${table.byteSize} IS NULL) OR (${table.objectKey} IS NOT NULL AND ${table.mimeType} IS NOT NULL AND ${table.byteSize} IS NOT NULL)`,
    ),
    check(
      "capture_media_subtitle_range_check",
      sql`(${table.subtitleStartMs} IS NULL AND ${table.subtitleEndMs} IS NULL) OR (${table.subtitleStartMs} >= 0 AND ${table.subtitleEndMs} >= ${table.subtitleStartMs})`,
    ),
  ],
);

/**
 * Ordered paragraphs inside one Capture ("Thread"). Paragraphs are anchors
 * for encounters; deleting one clears `encounters.thread_item_id` so linked
 * terms fall back to capture-level context.
 */
export const captureThreadItems = pgTable(
  "capture_thread_items",
  {
    id: uuid("id").primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    /** 1-based order shown as p1, p2, … on the capture page. */
    position: integer("position").notNull(),
    text: text("text").notNull(),
    /** Manual translation of this paragraph; independent of the capture-level translation. */
    translation: text("translation"),
    /** Optional character range inside the capture's saved source text. */
    startOffset: integer("start_offset"),
    endOffset: integer("end_offset"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("capture_thread_items_capture_position_unique").on(table.captureId, table.position),
    check("capture_thread_items_position_check", sql`${table.position} >= 1`),
    check(
      "capture_thread_items_offsets_check",
      sql`(${table.startOffset} IS NULL AND ${table.endOffset} IS NULL) OR (${table.startOffset} >= 0 AND ${table.endOffset} >= ${table.startOffset})`,
    ),
  ],
);

export type CaptureMergeSnapshot = {
  id: string;
  captureSessionId: string | null;
  uploadBatchId: string | null;
  batchPosition: number | null;
  status: (typeof captureStatusValues)[number];
  kind: (typeof captureKindValues)[number];
  frameStatus: (typeof captureFrameStatusValues)[number] | null;
  frameRequestedAt: string | null;
  frameAttemptedAt: string | null;
  frameError: string | null;
  textContent: string | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  objectKey: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  pdfPageNumber: number | null;
  pdfPageCount: number | null;
  pdfDocumentName: string | null;
  pdfPageText: string | null;
  pdfTextSpans: PdfTextSpan[] | null;
  mediaVersion: number;
  contentHash: string | null;
  contextText: string | null;
  contextSource: (typeof contextSourceValues)[number] | null;
  ocrStatus: (typeof ocrStatusValues)[number];
  ocrText: string | null;
  ocrConfidence: number | null;
  ocrWeakWords: number | null;
  ocrAttemptedAt: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: string | null;
  uploadedAt: string;
  curatedAt: string | null;
  updatedAt: string;
};

export type CaptureMergeSnapshotData = {
  /** The merged Capture before its first merge. */
  target: CaptureMergeSnapshot;
  /** Every source Capture folded in so far, in merge order. */
  sources: CaptureMergeSnapshot[];
};

export const captureMergeSnapshots = pgTable(
  "capture_merge_snapshots",
  {
    id: uuid("id").primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    data: jsonbValue("data").$type<CaptureMergeSnapshotData>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("capture_merge_snapshots_capture_unique").on(table.captureId)],
);

import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { captureSessions, captureUploadBatches } from "./capture-sessions";
import { subtitleCueStatusEnum, subtitleImportStatusEnum } from "./enums";

export const subtitleImports = pgTable(
  "subtitle_imports",
  {
    id: uuid("id").primaryKey(),
    captureSessionId: uuid("capture_session_id").references(() => captureSessions.id, { onDelete: "cascade" }),
    uploadBatchId: uuid("upload_batch_id")
      .notNull()
      .references(() => captureUploadBatches.id, { onDelete: "cascade" }),
    originalFilename: text("original_filename").notNull(),
    status: subtitleImportStatusEnum("status").notNull().default("queued"),
    totalCues: integer("total_cues").notNull(),
    importedCues: integer("imported_cues").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("subtitle_imports_status_created_at_idx").on(table.status, table.createdAt),
    uniqueIndex("subtitle_imports_upload_batch_unique").on(table.uploadBatchId),
    check(
      "subtitle_imports_counts_check",
      sql`${table.totalCues} > 0 AND ${table.importedCues} >= 0 AND ${table.importedCues} <= ${table.totalCues}`,
    ),
  ],
);

export const subtitleCues = pgTable(
  "subtitle_cues",
  {
    // The cue id is also the id of the text capture the worker creates. That
    // makes retries idempotent without a second identifier mapping.
    id: uuid("id").primaryKey(),
    subtitleImportId: uuid("subtitle_import_id")
      .notNull()
      .references(() => subtitleImports.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    text: text("text").notNull(),
    status: subtitleCueStatusEnum("status").notNull().default("pending"),
    importedAt: timestamp("imported_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subtitle_cues_import_position_unique").on(table.subtitleImportId, table.position),
    index("subtitle_cues_import_status_position_idx").on(table.subtitleImportId, table.status, table.position),
    check("subtitle_cues_position_check", sql`${table.position} >= 0`),
    check("subtitle_cues_time_range_check", sql`${table.startMs} >= 0 AND ${table.endMs} >= ${table.startMs}`),
  ],
);

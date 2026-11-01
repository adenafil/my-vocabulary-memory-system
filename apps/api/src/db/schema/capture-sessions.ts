import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const captureSessions = pgTable(
  "capture_sessions",
  {
    id: uuid("id").primaryKey(),
    name: text("name"),
    sourceType: text("source_type"),
    sourceTitle: text("source_title"),
    sourceDetail: text("source_detail"),
    sourceUrl: text("source_url"),
    encounteredAt: timestamp("encountered_at", { withTimezone: true }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("capture_sessions_updated_at_idx").on(table.updatedAt)],
);

export const captureUploadBatches = pgTable(
  "capture_upload_batches",
  {
    id: uuid("id").primaryKey(),
    captureSessionId: uuid("capture_session_id").references(() => captureSessions.id, { onDelete: "cascade" }),
    expectedCount: integer("expected_count").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("capture_upload_batches_session_idx").on(table.captureSessionId)],
);

export const mediaDeletionJobs = pgTable(
  "media_deletion_jobs",
  {
    id: uuid("id").primaryKey(),
    objectKey: text("object_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (table) => [index("media_deletion_jobs_created_at_idx").on(table.createdAt)],
);

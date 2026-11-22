import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { captureSessions, captureUploadBatches } from "./capture-sessions";
import { users } from "./users";
import {
  videoCueStatusEnum,
  videoImportStatusEnum,
  videoSourceKindEnum,
  videoSubtitleOriginEnum,
  videoSubtitleSourceEnum,
} from "./enums";

export const videoImports = pgTable(
  "video_imports",
  {
    id: uuid("id").primaryKey(),
    captureSessionId: uuid("capture_session_id").references(() => captureSessions.id, {
      onDelete: "set null",
    }),
    uploadBatchId: uuid("upload_batch_id").references(() => captureUploadBatches.id, {
      onDelete: "set null",
    }),
    // Remote imports are owned by the API key that created them. Server-side
    // imports leave this null and keep the original shared-inbox behaviour.
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    sourceKind: videoSourceKindEnum("source_kind").notNull().default("server_inbox"),
    /** Human label of the phone that pushed the frames, e.g. "Pixel 7". */
    deviceName: text("device_name"),
    /** Stable client-supplied idempotency key for remote creates. */
    clientRequestId: text("client_request_id"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    // Basename only. The file itself stays in VIDEO_INBOX_DIR and is deleted
    // after a clean run.
    sourceFilename: text("source_filename").notNull(),
    /** Nullable until a YouTube download reports the real size; 0 means "not downloaded yet". */
    sourceSizeBytes: bigint("source_size_bytes", { mode: "number" }).notNull().default(0),
    sourceTitle: text("source_title"),
    /** Canonical watch URL for youtube_url imports. */
    sourceUrl: text("source_url"),
    /** The validated 11-character id; always filled for youtube_url imports. */
    sourceVideoId: text("source_video_id"),
    sourceChannel: text("source_channel"),
    sourceDurationMs: integer("source_duration_ms"),
    /**
     * YouTube's embed permission. `false` means the channel owner disabled
     * embedding, so moments open on YouTube instead of playing in the app.
     * Null for local files, device imports, and legacy rows.
     */
    playableInEmbed: boolean("playable_in_embed"),
    /** Selected YouTube download quality; null for local files and legacy rows. */
    videoHeight: integer("video_height"),
    downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
    subtitleSource: videoSubtitleSourceEnum("subtitle_source").notNull(),
    subtitleTrackIndex: integer("subtitle_track_index"),
    subtitleLanguage: text("subtitle_language"),
    subtitleFilename: text("subtitle_filename"),
    /** Manual (`manual`) versus YouTube's ASR (`auto`); null for local files and uploads. */
    subtitleOrigin: videoSubtitleOriginEnum("subtitle_origin"),
    subtitleTranslated: boolean("subtitle_translated").notNull().default(false),
    status: videoImportStatusEnum("status").notNull().default("queued"),
    totalCues: integer("total_cues").notNull().default(0),
    processedCues: integer("processed_cues").notNull().default(0),
    failedCues: integer("failed_cues").notNull().default(0),
    skippedCues: integer("skipped_cues").notNull().default(0),
    offsetMs: integer("offset_ms").notNull().default(0),
    burnSubtitle: boolean("burn_subtitle").notNull().default(true),
    /**
     * YouTube imports may skip video downloads and store timestamp-only
     * `moment` captures. Still frames can be generated from the source later.
     * Non-YouTube imports always render frames.
     */
    captureFrames: boolean("capture_frames").notNull().default(true),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    sourceDeletedAt: timestamp("source_deleted_at", { withTimezone: true }),
    // Set when the owner asks the on-demand cron to start this import instead
    // of waiting for the nightly batch. The flag stays on the row after the
    // run; queries only read it for active imports.
    runRequestedAt: timestamp("run_requested_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "video_imports_counts_check",
      sql`${table.totalCues} >= 0 AND ${table.processedCues} >= 0 AND ${table.processedCues} <= ${table.totalCues} AND ${table.failedCues} >= 0 AND ${table.skippedCues} >= 0 AND ${table.failedCues} + ${table.skippedCues} <= ${table.processedCues}`,
    ),
    check("video_imports_source_size_check", sql`${table.sourceSizeBytes} >= 0`),
    check(
      "video_imports_subtitle_track_check",
      sql`${table.subtitleTrackIndex} IS NULL OR ${table.subtitleTrackIndex} >= 0`,
    ),
    check(
      "video_imports_youtube_source_check",
      sql`${table.sourceKind} <> 'youtube_url' OR (${table.sourceVideoId} IS NOT NULL AND ${table.sourceUrl} IS NOT NULL)`,
    ),
    check(
      "video_imports_youtube_duration_check",
      sql`${table.sourceDurationMs} IS NULL OR ${table.sourceDurationMs} > 0`,
    ),
    check(
      "video_imports_video_height_check",
      sql`${table.videoHeight} IS NULL OR (${table.sourceKind} = 'youtube_url' AND ${table.videoHeight} IN (480, 720))`,
    ),
    index("video_imports_status_created_at_idx").on(table.status, table.createdAt),
    index("video_imports_capture_session_id_idx").on(table.captureSessionId),
    index("video_imports_user_id_idx").on(table.userId),
    index("video_imports_source_filename_created_at_idx").on(table.sourceFilename, table.createdAt),
    // A film can only have one import in flight. Completed and failed imports
    // stay out of the index so the same file can be imported again later.
    // Remote imports are scoped to the owner and keyed by device too, because
    // two accounts or two phones may hold a file with the same basename.
    uniqueIndex("video_imports_active_source_unique")
      .on(table.sourceFilename)
      .where(sql`${table.status} in ('queued', 'preparing', 'processing') and ${table.sourceKind} = 'server_inbox'`),
    uniqueIndex("video_imports_active_remote_unique")
      .on(table.userId, table.sourceFilename, table.deviceName)
      .where(sql`${table.status} in ('queued', 'preparing', 'processing') and ${table.sourceKind} = 'device_remote'`),
    // One active import per YouTube video, regardless of who queued it.
    uniqueIndex("video_imports_active_youtube_unique")
      .on(table.sourceVideoId)
      .where(sql`${table.status} in ('queued', 'preparing', 'processing') and ${table.sourceKind} = 'youtube_url'`),
    uniqueIndex("video_imports_client_request_unique")
      .on(table.userId, table.clientRequestId)
      .where(sql`${table.clientRequestId} is not null`),
  ],
);

export const videoCues = pgTable(
  "video_cues",
  {
    // The cue id is also the id of the image capture the worker creates. That
    // makes retries idempotent without a second identifier mapping.
    id: uuid("id").primaryKey(),
    videoImportId: uuid("video_import_id")
      .notNull()
      .references(() => videoImports.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    text: text("text").notNull(),
    status: videoCueStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("video_cues_import_position_unique").on(table.videoImportId, table.position),
    index("video_cues_import_status_position_idx").on(
      table.videoImportId,
      table.status,
      table.position,
    ),
    check("video_cues_position_check", sql`${table.position} >= 0`),
    check("video_cues_attempts_check", sql`${table.attempts} >= 0`),
    check(
      "video_cues_time_range_check",
      sql`${table.startMs} >= 0 AND ${table.endMs} > ${table.startMs}`,
    ),
  ],
);

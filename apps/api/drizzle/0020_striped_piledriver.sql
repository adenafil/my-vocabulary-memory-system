CREATE TYPE "public"."video_cue_status" AS ENUM('pending', 'processing', 'completed', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."video_import_status" AS ENUM('queued', 'preparing', 'processing', 'completed', 'failed', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."video_subtitle_source" AS ENUM('embedded', 'upload');--> statement-breakpoint
ALTER TYPE "public"."capture_context_source" ADD VALUE 'subtitle';--> statement-breakpoint
CREATE TABLE "video_cues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"video_import_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"start_ms" integer NOT NULL,
	"end_ms" integer NOT NULL,
	"text" text NOT NULL,
	"status" "video_cue_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "video_cues_position_check" CHECK ("video_cues"."position" >= 0),
	CONSTRAINT "video_cues_attempts_check" CHECK ("video_cues"."attempts" >= 0),
	CONSTRAINT "video_cues_time_range_check" CHECK ("video_cues"."start_ms" >= 0 AND "video_cues"."end_ms" > "video_cues"."start_ms")
);
--> statement-breakpoint
CREATE TABLE "video_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_session_id" uuid,
	"upload_batch_id" uuid,
	"source_filename" text NOT NULL,
	"source_size_bytes" bigint NOT NULL,
	"source_title" text,
	"subtitle_source" "video_subtitle_source" NOT NULL,
	"subtitle_track_index" integer,
	"subtitle_language" text,
	"subtitle_filename" text,
	"status" "video_import_status" DEFAULT 'queued' NOT NULL,
	"total_cues" integer DEFAULT 0 NOT NULL,
	"processed_cues" integer DEFAULT 0 NOT NULL,
	"failed_cues" integer DEFAULT 0 NOT NULL,
	"skipped_cues" integer DEFAULT 0 NOT NULL,
	"offset_ms" integer DEFAULT 0 NOT NULL,
	"burn_subtitle" boolean DEFAULT true NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"source_deleted_at" timestamp with time zone,
	CONSTRAINT "video_imports_counts_check" CHECK ("video_imports"."total_cues" >= 0 AND "video_imports"."processed_cues" >= 0 AND "video_imports"."processed_cues" <= "video_imports"."total_cues" AND "video_imports"."failed_cues" >= 0 AND "video_imports"."skipped_cues" >= 0 AND "video_imports"."failed_cues" + "video_imports"."skipped_cues" <= "video_imports"."processed_cues"),
	CONSTRAINT "video_imports_source_size_check" CHECK ("video_imports"."source_size_bytes" > 0),
	CONSTRAINT "video_imports_subtitle_track_check" CHECK ("video_imports"."subtitle_track_index" IS NULL OR "video_imports"."subtitle_track_index" >= 0)
);
--> statement-breakpoint
ALTER TABLE "video_cues" ADD CONSTRAINT "video_cues_video_import_id_video_imports_id_fk" FOREIGN KEY ("video_import_id") REFERENCES "public"."video_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_capture_session_id_capture_sessions_id_fk" FOREIGN KEY ("capture_session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_upload_batch_id_capture_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."capture_upload_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "video_cues_import_position_unique" ON "video_cues" USING btree ("video_import_id","position");--> statement-breakpoint
CREATE INDEX "video_cues_import_status_position_idx" ON "video_cues" USING btree ("video_import_id","status","position");--> statement-breakpoint
CREATE INDEX "video_imports_status_created_at_idx" ON "video_imports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "video_imports_capture_session_id_idx" ON "video_imports" USING btree ("capture_session_id");--> statement-breakpoint
CREATE INDEX "video_imports_source_filename_created_at_idx" ON "video_imports" USING btree ("source_filename","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "video_imports_active_source_unique" ON "video_imports" USING btree ("source_filename") WHERE "video_imports"."status" in ('queued', 'preparing', 'processing');
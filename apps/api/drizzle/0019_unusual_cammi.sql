CREATE TYPE "public"."subtitle_cue_status" AS ENUM('pending', 'imported');--> statement-breakpoint
CREATE TYPE "public"."subtitle_import_status" AS ENUM('queued', 'processing', 'completed', 'failed', 'canceled');--> statement-breakpoint
CREATE TABLE "subtitle_cues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"subtitle_import_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"start_ms" integer NOT NULL,
	"end_ms" integer NOT NULL,
	"text" text NOT NULL,
	"status" "subtitle_cue_status" DEFAULT 'pending' NOT NULL,
	"imported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subtitle_cues_position_check" CHECK ("subtitle_cues"."position" >= 0),
	CONSTRAINT "subtitle_cues_time_range_check" CHECK ("subtitle_cues"."start_ms" >= 0 AND "subtitle_cues"."end_ms" >= "subtitle_cues"."start_ms")
);
--> statement-breakpoint
CREATE TABLE "subtitle_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_session_id" uuid,
	"upload_batch_id" uuid NOT NULL,
	"original_filename" text NOT NULL,
	"status" "subtitle_import_status" DEFAULT 'queued' NOT NULL,
	"total_cues" integer NOT NULL,
	"imported_cues" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "subtitle_imports_counts_check" CHECK ("subtitle_imports"."total_cues" > 0 AND "subtitle_imports"."imported_cues" >= 0 AND "subtitle_imports"."imported_cues" <= "subtitle_imports"."total_cues")
);
--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "subtitle_start_ms" integer;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "subtitle_end_ms" integer;--> statement-breakpoint
ALTER TABLE "subtitle_cues" ADD CONSTRAINT "subtitle_cues_subtitle_import_id_subtitle_imports_id_fk" FOREIGN KEY ("subtitle_import_id") REFERENCES "public"."subtitle_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subtitle_imports" ADD CONSTRAINT "subtitle_imports_capture_session_id_capture_sessions_id_fk" FOREIGN KEY ("capture_session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subtitle_imports" ADD CONSTRAINT "subtitle_imports_upload_batch_id_capture_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."capture_upload_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subtitle_cues_import_position_unique" ON "subtitle_cues" USING btree ("subtitle_import_id","position");--> statement-breakpoint
CREATE INDEX "subtitle_cues_import_status_position_idx" ON "subtitle_cues" USING btree ("subtitle_import_id","status","position");--> statement-breakpoint
CREATE INDEX "subtitle_imports_status_created_at_idx" ON "subtitle_imports" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subtitle_imports_upload_batch_unique" ON "subtitle_imports" USING btree ("upload_batch_id");--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_subtitle_range_check" CHECK (("captures"."subtitle_start_ms" IS NULL AND "captures"."subtitle_end_ms" IS NULL) OR ("captures"."subtitle_start_ms" >= 0 AND "captures"."subtitle_end_ms" >= "captures"."subtitle_start_ms"));
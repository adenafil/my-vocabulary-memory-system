CREATE TYPE "public"."default_workspace" AS ENUM('sessions', 'inbox');--> statement-breakpoint
CREATE TABLE "capture_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text,
	"source_type" text,
	"source_title" text,
	"source_detail" text,
	"source_url" text,
	"encountered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "capture_upload_batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_session_id" uuid,
	"expected_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_deletion_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "capture_session_id" uuid;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "upload_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "batch_position" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "default_workspace" "default_workspace" DEFAULT 'sessions' NOT NULL;--> statement-breakpoint
ALTER TABLE "capture_upload_batches" ADD CONSTRAINT "capture_upload_batches_capture_session_id_capture_sessions_id_fk" FOREIGN KEY ("capture_session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_sessions_updated_at_idx" ON "capture_sessions" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "capture_upload_batches_session_idx" ON "capture_upload_batches" USING btree ("capture_session_id");--> statement-breakpoint
CREATE INDEX "media_deletion_jobs_created_at_idx" ON "media_deletion_jobs" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_capture_session_id_capture_sessions_id_fk" FOREIGN KEY ("capture_session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_upload_batch_id_capture_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."capture_upload_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "captures_session_id_idx" ON "captures" USING btree ("capture_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "captures_upload_batch_position_unique" ON "captures" USING btree ("upload_batch_id","batch_position");

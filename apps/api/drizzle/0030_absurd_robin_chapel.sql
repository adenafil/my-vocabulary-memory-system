CREATE TABLE "capture_media" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_id" uuid NOT NULL,
	"source_capture_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"object_key" text NOT NULL,
	"original_filename" text,
	"mime_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"width" integer,
	"height" integer,
	"media_version" integer DEFAULT 1 NOT NULL,
	"subtitle_start_ms" integer,
	"subtitle_end_ms" integer,
	"context_text" text,
	"source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_media_byte_size_check" CHECK ("capture_media"."byte_size" >= 0),
	CONSTRAINT "capture_media_subtitle_range_check" CHECK (("capture_media"."subtitle_start_ms" IS NULL AND "capture_media"."subtitle_end_ms" IS NULL) OR ("capture_media"."subtitle_start_ms" >= 0 AND "capture_media"."subtitle_end_ms" >= "capture_media"."subtitle_start_ms"))
);
--> statement-breakpoint
CREATE TABLE "capture_merge_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_id" uuid NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "encounters" ADD COLUMN "capture_media_id" uuid;--> statement-breakpoint
ALTER TABLE "capture_media" ADD CONSTRAINT "capture_media_capture_id_captures_id_fk" FOREIGN KEY ("capture_id") REFERENCES "public"."captures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_merge_snapshots" ADD CONSTRAINT "capture_merge_snapshots_capture_id_captures_id_fk" FOREIGN KEY ("capture_id") REFERENCES "public"."captures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "capture_media_source_capture_unique" ON "capture_media" USING btree ("source_capture_id");--> statement-breakpoint
CREATE UNIQUE INDEX "capture_media_object_key_unique" ON "capture_media" USING btree ("object_key");--> statement-breakpoint
CREATE UNIQUE INDEX "capture_media_capture_primary_unique" ON "capture_media" USING btree ("capture_id") WHERE "capture_media"."is_primary";--> statement-breakpoint
CREATE INDEX "capture_media_capture_start_idx" ON "capture_media" USING btree ("capture_id","subtitle_start_ms","id");--> statement-breakpoint
CREATE UNIQUE INDEX "capture_merge_snapshots_capture_unique" ON "capture_merge_snapshots" USING btree ("capture_id");--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_capture_media_id_capture_media_id_fk" FOREIGN KEY ("capture_media_id") REFERENCES "public"."capture_media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "encounters_capture_media_id_idx" ON "encounters" USING btree ("capture_media_id");
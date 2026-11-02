ALTER TABLE "video_imports" DROP CONSTRAINT "video_imports_source_size_check";--> statement-breakpoint
ALTER TABLE "video_imports" ALTER COLUMN "source_size_bytes" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "source_video_id" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "source_channel" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "source_duration_ms" integer;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "downloaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "subtitle_origin" "video_subtitle_origin";--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "subtitle_translated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "video_imports_active_youtube_unique" ON "video_imports" USING btree ("source_video_id") WHERE "video_imports"."status" in ('queued', 'preparing', 'processing') and "video_imports"."source_kind" = 'youtube_url';--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_youtube_source_check" CHECK ("video_imports"."source_kind" <> 'youtube_url' OR ("video_imports"."source_video_id" IS NOT NULL AND "video_imports"."source_url" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_youtube_duration_check" CHECK ("video_imports"."source_duration_ms" IS NULL OR "video_imports"."source_duration_ms" > 0);--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_source_size_check" CHECK ("video_imports"."source_size_bytes" >= 0);
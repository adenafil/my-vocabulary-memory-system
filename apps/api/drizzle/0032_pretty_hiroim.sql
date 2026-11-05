ALTER TABLE "captures" DROP CONSTRAINT "captures_kind_check";--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "frame_status" "capture_frame_status";--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "frame_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "frame_attempted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "frame_error" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "capture_frames" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "captures_frame_status_requested_idx" ON "captures" USING btree ("frame_status","frame_requested_at");--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_frame_status_check" CHECK ("captures"."frame_status" IS NULL OR "captures"."capture_kind" = 'moment');--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_kind_check" CHECK (("captures"."capture_kind" = 'image' AND "captures"."object_key" IS NOT NULL) OR ("captures"."capture_kind" = 'text' AND "captures"."text_content" IS NOT NULL AND "captures"."object_key" IS NULL) OR ("captures"."capture_kind" = 'moment' AND "captures"."text_content" IS NULL AND "captures"."object_key" IS NULL));
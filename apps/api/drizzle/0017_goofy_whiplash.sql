CREATE TYPE "public"."capture_context_source" AS ENUM('manual', 'ocr');--> statement-breakpoint
CREATE TYPE "public"."capture_ocr_status" AS ENUM('pending', 'applied', 'suggested', 'empty', 'failed', 'skipped', 'dismissed', 'not_applicable');--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "context_source" "capture_context_source";--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "ocr_status" "capture_ocr_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "ocr_text" text;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "ocr_confidence" integer;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "ocr_weak_words" integer;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "ocr_attempted_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "captures_ocr_status_idx" ON "captures" USING btree ("ocr_status","uploaded_at","id");--> statement-breakpoint
UPDATE "captures" SET "ocr_status" = 'not_applicable' WHERE "capture_kind" = 'text';--> statement-breakpoint
UPDATE "captures" SET "context_source" = 'manual' WHERE "context_text" IS NOT NULL AND btrim("context_text") <> '';--> statement-breakpoint
UPDATE "captures" SET "ocr_status" = 'skipped' WHERE "capture_kind" = 'image' AND "context_text" IS NOT NULL AND btrim("context_text") <> '';
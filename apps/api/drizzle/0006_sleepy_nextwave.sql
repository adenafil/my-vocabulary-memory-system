CREATE TYPE "public"."capture_kind" AS ENUM('image', 'text');--> statement-breakpoint
ALTER TABLE "captures" ALTER COLUMN "object_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ALTER COLUMN "mime_type" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ALTER COLUMN "byte_size" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ALTER COLUMN "width" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ALTER COLUMN "height" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "capture_kind" "capture_kind" DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "text_content" text;--> statement-breakpoint
CREATE INDEX "captures_text_content_idx" ON "captures" USING btree ("text_content");--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_kind_check" CHECK (("captures"."capture_kind" = 'image' AND "captures"."object_key" IS NOT NULL) OR ("captures"."capture_kind" = 'text' AND "captures"."text_content" IS NOT NULL AND "captures"."object_key" IS NULL AND "captures"."thumbnail_object_key" IS NULL));
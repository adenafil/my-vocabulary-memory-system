INSERT INTO "media_deletion_jobs" ("id", "object_key")
SELECT gen_random_uuid(), "thumbnail_object_key" FROM "captures" WHERE "thumbnail_object_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" DROP CONSTRAINT "captures_kind_check";--> statement-breakpoint
DROP INDEX "captures_thumbnail_object_key_unique";--> statement-breakpoint
ALTER TABLE "captures" DROP COLUMN "thumbnail_object_key";--> statement-breakpoint
ALTER TABLE "captures" DROP COLUMN "thumbnail_byte_size";--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_kind_check" CHECK (("captures"."capture_kind" = 'image' AND "captures"."object_key" IS NOT NULL) OR ("captures"."capture_kind" = 'text' AND "captures"."text_content" IS NOT NULL AND "captures"."object_key" IS NULL));
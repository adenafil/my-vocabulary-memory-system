ALTER TABLE "captures" ADD COLUMN "thumbnail_byte_size" bigint;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "media_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX "captures_media_version_idx" ON "captures" USING btree ("media_version");
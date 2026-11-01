DROP INDEX "captures_text_content_idx";--> statement-breakpoint
CREATE INDEX "captures_text_content_trgm_idx" ON "captures" USING gin ("text_content" gin_trgm_ops);
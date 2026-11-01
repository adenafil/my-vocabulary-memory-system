DROP INDEX "captures_context_text_idx";--> statement-breakpoint
CREATE INDEX "captures_context_text_trgm_idx" ON "captures" USING gin ("context_text" gin_trgm_ops);
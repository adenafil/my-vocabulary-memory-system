CREATE INDEX "encounters_created_at_idx" ON "encounters" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "terms_created_at_idx" ON "terms" USING btree ("created_at");
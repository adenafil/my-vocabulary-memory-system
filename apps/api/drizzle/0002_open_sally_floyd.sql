CREATE INDEX "captures_context_text_idx" ON "captures" USING btree ("context_text");--> statement-breakpoint
CREATE INDEX "encounters_surface_form_idx" ON "encounters" USING btree ("surface_form");
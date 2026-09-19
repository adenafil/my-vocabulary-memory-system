CREATE TABLE "term_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"term_id" uuid NOT NULL,
	"encounter_id" uuid,
	"recognition" "recognition" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "term_reviews" ADD CONSTRAINT "term_reviews_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "term_reviews" ADD CONSTRAINT "term_reviews_encounter_id_encounters_id_fk" FOREIGN KEY ("encounter_id") REFERENCES "public"."encounters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "term_reviews_term_id_idx" ON "term_reviews" USING btree ("term_id");--> statement-breakpoint
CREATE INDEX "term_reviews_created_at_idx" ON "term_reviews" USING btree ("created_at");
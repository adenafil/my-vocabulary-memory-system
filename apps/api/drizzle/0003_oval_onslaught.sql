DROP INDEX "terms_normalized_form_unique";--> statement-breakpoint
UPDATE "terms" SET "part_of_speech" = '' WHERE "part_of_speech" IS NULL;--> statement-breakpoint
UPDATE "terms" SET "part_of_speech" = lower(trim(BOTH FROM "part_of_speech"));--> statement-breakpoint
ALTER TABLE "terms" ALTER COLUMN "part_of_speech" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "terms" ALTER COLUMN "part_of_speech" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "terms_normalized_form_pos_unique" ON "terms" USING btree ("normalized_form","part_of_speech");
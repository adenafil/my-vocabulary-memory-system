UPDATE "encounters" SET "recognition" = 'unknown' WHERE "recognition" IS NULL;--> statement-breakpoint
ALTER TABLE "encounters" ALTER COLUMN "recognition" SET DEFAULT 'unknown';--> statement-breakpoint
ALTER TABLE "encounters" ALTER COLUMN "recognition" SET NOT NULL;

LOCK TABLE "captures" IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
WITH ranked_duplicate_hashes AS (
	SELECT "id", row_number() OVER (
		PARTITION BY "content_hash"
		ORDER BY "uploaded_at" ASC, "id" ASC
	) AS duplicate_rank
	FROM "captures"
	WHERE "content_hash" IS NOT NULL
)
UPDATE "captures"
SET "content_hash" = NULL
FROM ranked_duplicate_hashes
WHERE "captures"."id" = ranked_duplicate_hashes."id"
	AND ranked_duplicate_hashes.duplicate_rank > 1;--> statement-breakpoint
CREATE UNIQUE INDEX "captures_content_hash_unique" ON "captures" USING btree ("content_hash");

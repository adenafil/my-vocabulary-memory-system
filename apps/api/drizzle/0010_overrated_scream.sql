CREATE TABLE "term_list_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL
);--> statement-breakpoint
INSERT INTO "term_list_state" ("id", "revision") VALUES (1, 0) ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "bump_term_list_revision"() RETURNS trigger AS $$
BEGIN
  UPDATE "term_list_state" SET "revision" = "revision" + 1 WHERE "id" = 1;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "terms_list_revision_trigger" AFTER INSERT OR UPDATE OR DELETE ON "terms" FOR EACH ROW EXECUTE FUNCTION "bump_term_list_revision"();--> statement-breakpoint
CREATE TRIGGER "encounters_list_revision_trigger" AFTER INSERT OR UPDATE OR DELETE ON "encounters" FOR EACH ROW EXECUTE FUNCTION "bump_term_list_revision"();

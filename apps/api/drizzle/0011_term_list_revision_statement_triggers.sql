DROP TRIGGER "terms_list_revision_trigger" ON "terms";--> statement-breakpoint
DROP TRIGGER "encounters_list_revision_trigger" ON "encounters";--> statement-breakpoint
DROP FUNCTION "bump_term_list_revision"();--> statement-breakpoint
CREATE FUNCTION "bump_term_list_revision_from_new_rows"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM new_rows) THEN
    UPDATE "term_list_state" SET "revision" = "revision" + 1 WHERE "id" = 1;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE FUNCTION "bump_term_list_revision_from_old_rows"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM old_rows) THEN
    UPDATE "term_list_state" SET "revision" = "revision" + 1 WHERE "id" = 1;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "terms_list_revision_insert_trigger" AFTER INSERT ON "terms" REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_new_rows"();--> statement-breakpoint
CREATE TRIGGER "terms_list_revision_update_trigger" AFTER UPDATE ON "terms" REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_new_rows"();--> statement-breakpoint
CREATE TRIGGER "terms_list_revision_delete_trigger" AFTER DELETE ON "terms" REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_old_rows"();--> statement-breakpoint
CREATE TRIGGER "encounters_list_revision_insert_trigger" AFTER INSERT ON "encounters" REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_new_rows"();--> statement-breakpoint
CREATE TRIGGER "encounters_list_revision_update_trigger" AFTER UPDATE ON "encounters" REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_new_rows"();--> statement-breakpoint
CREATE TRIGGER "encounters_list_revision_delete_trigger" AFTER DELETE ON "encounters" REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION "bump_term_list_revision_from_old_rows"();

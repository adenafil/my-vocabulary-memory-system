-- Legacy merge snapshots were written through Drizzle's built-in jsonb type,
-- which stringified the object before sending it to Bun SQL. PostgreSQL
-- therefore stored a JSON string ("{\"target\":...}") instead of the object
-- itself. Unwrap those rows back into real jsonb objects. New writes go
-- through the pass-through jsonbValue column type and are unaffected.
UPDATE "capture_merge_snapshots"
SET "data" = ("data" #>> '{}')::jsonb,
    "updated_at" = now()
WHERE jsonb_typeof("data") = 'string'
  AND left(btrim("data" #>> '{}'), 10) = '{"target":';

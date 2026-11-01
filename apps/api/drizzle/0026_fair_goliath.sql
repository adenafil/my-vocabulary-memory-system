CREATE TYPE "public"."api_key_scope" AS ENUM('video_import');--> statement-breakpoint
CREATE TYPE "public"."video_source_kind" AS ENUM('server_inbox', 'device_remote');--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" "api_key_scope"[] DEFAULT '{video_import}'::api_key_scope[] NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "video_imports_active_source_unique";--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "source_kind" "video_source_kind" DEFAULT 'server_inbox' NOT NULL;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "device_name" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "client_request_id" text;--> statement-breakpoint
ALTER TABLE "video_imports" ADD COLUMN "last_activity_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_token_hash_unique" ON "api_keys" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "api_keys_user_id_idx" ON "api_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "api_keys_prefix_idx" ON "api_keys" USING btree ("prefix");--> statement-breakpoint
ALTER TABLE "video_imports" ADD CONSTRAINT "video_imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_imports_user_id_idx" ON "video_imports" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "video_imports_active_remote_unique" ON "video_imports" USING btree ("user_id","source_filename","device_name") WHERE "video_imports"."status" in ('queued', 'preparing', 'processing') and "video_imports"."source_kind" = 'device_remote';--> statement-breakpoint
CREATE UNIQUE INDEX "video_imports_client_request_unique" ON "video_imports" USING btree ("user_id","client_request_id") WHERE "video_imports"."client_request_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "video_imports_active_source_unique" ON "video_imports" USING btree ("source_filename") WHERE "video_imports"."status" in ('queued', 'preparing', 'processing') and "video_imports"."source_kind" = 'server_inbox';--> statement-breakpoint
-- Backfill ownership only when the instance has exactly one account. Multi-user
-- installs keep legacy rows unowned so nothing changes for them.
UPDATE "video_imports"
SET "user_id" = (SELECT "id" FROM "users" ORDER BY "created_at" LIMIT 1)
WHERE "user_id" IS NULL AND (SELECT count(*) FROM "users") = 1;
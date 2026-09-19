CREATE TYPE "public"."capture_status" AS ENUM('inbox', 'in_progress', 'curated', 'archived');--> statement-breakpoint
CREATE TYPE "public"."recognition" AS ENUM('unknown', 'familiar', 'uncertain', 'known');--> statement-breakpoint
CREATE TABLE "captures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"status" "capture_status" DEFAULT 'inbox' NOT NULL,
	"object_key" text NOT NULL,
	"thumbnail_object_key" text,
	"original_filename" text,
	"mime_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"content_hash" text,
	"context_text" text,
	"translation" text,
	"personal_note" text,
	"source_type" text,
	"source_title" text,
	"source_detail" text,
	"source_url" text,
	"encountered_at" timestamp with time zone,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"curated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "encounters" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_id" uuid NOT NULL,
	"term_id" uuid NOT NULL,
	"surface_form" text,
	"meaning_in_context" text,
	"recognition" "recognition",
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "terms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"canonical_form" text NOT NULL,
	"normalized_form" text NOT NULL,
	"part_of_speech" text,
	"general_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_capture_id_captures_id_fk" FOREIGN KEY ("capture_id") REFERENCES "public"."captures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "captures_object_key_unique" ON "captures" USING btree ("object_key");--> statement-breakpoint
CREATE UNIQUE INDEX "captures_thumbnail_object_key_unique" ON "captures" USING btree ("thumbnail_object_key");--> statement-breakpoint
CREATE INDEX "captures_status_idx" ON "captures" USING btree ("status");--> statement-breakpoint
CREATE INDEX "captures_uploaded_at_idx" ON "captures" USING btree ("uploaded_at");--> statement-breakpoint
CREATE INDEX "captures_encountered_at_idx" ON "captures" USING btree ("encountered_at");--> statement-breakpoint
CREATE INDEX "encounters_capture_id_idx" ON "encounters" USING btree ("capture_id");--> statement-breakpoint
CREATE INDEX "encounters_term_id_idx" ON "encounters" USING btree ("term_id");--> statement-breakpoint
CREATE INDEX "encounters_term_created_at_idx" ON "encounters" USING btree ("term_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_unique" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_normalized_form_unique" ON "terms" USING btree ("normalized_form");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_unique" ON "users" USING btree ("username");
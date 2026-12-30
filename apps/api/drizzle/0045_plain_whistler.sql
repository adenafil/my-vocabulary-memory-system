CREATE TABLE "session_term_sorts" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"sort" text DEFAULT 'recent' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_term_sorts_sort_check" CHECK ("session_term_sorts"."sort" in ('recent', 'alpha'))
);
--> statement-breakpoint
ALTER TABLE "session_term_sorts" ADD CONSTRAINT "session_term_sorts_session_id_capture_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE cascade ON UPDATE no action;
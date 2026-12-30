CREATE TABLE "session_reading_positions" (
	"session_id" uuid NOT NULL,
	"sort" text NOT NULL,
	"encounter_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_reading_positions_session_id_sort_pk" PRIMARY KEY("session_id","sort"),
	CONSTRAINT "session_reading_positions_sort_check" CHECK ("session_reading_positions"."sort" in ('recent', 'alpha'))
);
--> statement-breakpoint
ALTER TABLE "session_reading_positions" ADD CONSTRAINT "session_reading_positions_session_id_capture_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."capture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_reading_positions" ADD CONSTRAINT "session_reading_positions_encounter_id_encounters_id_fk" FOREIGN KEY ("encounter_id") REFERENCES "public"."encounters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_reading_positions_encounter_id_idx" ON "session_reading_positions" USING btree ("encounter_id");
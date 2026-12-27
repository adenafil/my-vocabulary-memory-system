CREATE TABLE "capture_thread_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"capture_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"text" text NOT NULL,
	"start_offset" integer,
	"end_offset" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_thread_items_position_check" CHECK ("capture_thread_items"."position" >= 1),
	CONSTRAINT "capture_thread_items_offsets_check" CHECK (("capture_thread_items"."start_offset" IS NULL AND "capture_thread_items"."end_offset" IS NULL) OR ("capture_thread_items"."start_offset" >= 0 AND "capture_thread_items"."end_offset" >= "capture_thread_items"."start_offset"))
);
--> statement-breakpoint
ALTER TABLE "encounters" ADD COLUMN "thread_item_id" uuid;--> statement-breakpoint
ALTER TABLE "capture_thread_items" ADD CONSTRAINT "capture_thread_items_capture_id_captures_id_fk" FOREIGN KEY ("capture_id") REFERENCES "public"."captures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "capture_thread_items_capture_position_unique" ON "capture_thread_items" USING btree ("capture_id","position");--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_thread_item_id_capture_thread_items_id_fk" FOREIGN KEY ("thread_item_id") REFERENCES "public"."capture_thread_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "encounters_thread_item_id_idx" ON "encounters" USING btree ("thread_item_id");
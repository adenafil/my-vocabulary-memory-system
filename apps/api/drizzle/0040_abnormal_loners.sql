ALTER TABLE "captures" ADD COLUMN "pdf_page_number" integer;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "pdf_page_count" integer;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "pdf_document_name" text;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "pdf_page_text" text;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "pdf_text_spans" jsonb;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_pdf_page_check" CHECK (("captures"."pdf_page_number" IS NULL AND "captures"."pdf_page_count" IS NULL AND "captures"."pdf_document_name" IS NULL AND "captures"."pdf_page_text" IS NULL AND "captures"."pdf_text_spans" IS NULL) OR ("captures"."capture_kind" = 'image' AND "captures"."pdf_page_number" >= 1 AND "captures"."pdf_page_count" >= "captures"."pdf_page_number" AND btrim("captures"."pdf_document_name") <> '' AND jsonb_typeof("captures"."pdf_text_spans") = 'array'));
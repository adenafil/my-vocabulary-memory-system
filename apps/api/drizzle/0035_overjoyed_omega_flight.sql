ALTER TABLE "users" ADD COLUMN "ai_prompt_mcp_name" text DEFAULT 'lexicon';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_prompt_use_mcp" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_ai_prompt_mcp_name_length_check" CHECK ("users"."ai_prompt_mcp_name" is null or char_length("users"."ai_prompt_mcp_name") <= 80);
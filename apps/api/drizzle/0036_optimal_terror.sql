ALTER TABLE "users" DROP CONSTRAINT "users_ai_prompt_mcp_name_length_check";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "ai_prompt_mcp_name";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "ai_prompt_use_mcp";
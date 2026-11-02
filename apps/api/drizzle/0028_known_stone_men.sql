CREATE TYPE "public"."video_subtitle_origin" AS ENUM('manual', 'auto');--> statement-breakpoint
ALTER TYPE "public"."capture_context_source" ADD VALUE 'subtitle_auto';--> statement-breakpoint
ALTER TYPE "public"."video_source_kind" ADD VALUE 'youtube_url';--> statement-breakpoint
ALTER TYPE "public"."video_subtitle_source" ADD VALUE 'youtube';
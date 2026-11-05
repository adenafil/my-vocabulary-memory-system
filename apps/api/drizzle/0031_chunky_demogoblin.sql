CREATE TYPE "public"."capture_frame_status" AS ENUM('queued', 'processing', 'failed');--> statement-breakpoint
ALTER TYPE "public"."capture_kind" ADD VALUE 'moment';
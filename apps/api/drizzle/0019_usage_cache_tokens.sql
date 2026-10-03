ALTER TABLE "agent_usage" ADD COLUMN "cache_read_tokens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_usage" ADD COLUMN "cache_write_tokens" integer DEFAULT 0 NOT NULL;
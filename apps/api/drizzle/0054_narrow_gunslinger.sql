ALTER TABLE "chat_queue" ADD COLUMN "draft_monitors" jsonb;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "monitor_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;
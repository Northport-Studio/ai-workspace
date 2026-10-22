ALTER TABLE "chat_queue" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "context_paths" jsonb;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "context" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;

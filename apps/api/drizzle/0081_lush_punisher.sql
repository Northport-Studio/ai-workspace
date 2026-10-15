ALTER TABLE "chat" ADD COLUMN "scope" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "from_chat" jsonb;
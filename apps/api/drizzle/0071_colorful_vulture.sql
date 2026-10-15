ALTER TABLE "agent_account" ADD COLUMN "identity_email" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "identity_id" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "added" jsonb;
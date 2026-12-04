ALTER TABLE "chat" ADD COLUMN "conversation_id" text;--> statement-breakpoint
ALTER TABLE "conversation_message" ADD COLUMN "agent_meta" jsonb;
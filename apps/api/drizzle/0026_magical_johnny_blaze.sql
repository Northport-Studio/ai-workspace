ALTER TABLE "chat" ADD COLUMN "turn_id" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "resumes_turn_id" text;
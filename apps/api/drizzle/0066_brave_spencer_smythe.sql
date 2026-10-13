ALTER TABLE "chat" ADD COLUMN "board_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "context_docs" jsonb;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "prototype_prefs" jsonb;--> statement-breakpoint
CREATE INDEX "chat_doc_idx" ON "chat" USING btree ("workspace_id","board_id","doc_id");
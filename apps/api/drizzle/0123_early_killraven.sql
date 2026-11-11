ALTER TABLE "workspace" ADD COLUMN "ask_before_agent_doc_edits" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "turn_id" text;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "batch_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "mode" text DEFAULT 'proposed' NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "agent" text;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD CONSTRAINT "doc_edit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "doc_edit_batch_idx" ON "doc_edit" USING btree ("batch_id");--> statement-breakpoint
-- Edits from before batches are each a batch of their own.
UPDATE "doc_edit" SET "batch_id" = "id" WHERE "batch_id" = '';
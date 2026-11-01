ALTER TABLE "chat" ADD COLUMN "cli_sessions" jsonb;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "parent_chat_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "kind" text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "step_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "source_seq" integer;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "request_key" text;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "from_agent_id" text;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "to_agent_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_parent_chat_id_chat_id_fk" FOREIGN KEY ("parent_chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_from_agent_id_workspace_agent_id_fk" FOREIGN KEY ("from_agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_to_agent_id_workspace_agent_id_fk" FOREIGN KEY ("to_agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_request_key_idx" ON "chat" USING btree ("parent_chat_id","request_key") WHERE "chat"."request_key" is not null;--> statement-breakpoint
CREATE INDEX "chat_parent_idx" ON "chat" USING btree ("parent_chat_id");
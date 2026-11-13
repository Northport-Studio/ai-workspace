ALTER TABLE "comment_thread" ADD COLUMN "resolved_by_agent_id" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "resolved_by_agent_name" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "sent_by" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "sent_agent" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "sent_chat_id" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "sent_message_id" text;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD CONSTRAINT "comment_thread_resolved_by_agent_id_workspace_agent_id_fk" FOREIGN KEY ("resolved_by_agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD CONSTRAINT "comment_thread_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
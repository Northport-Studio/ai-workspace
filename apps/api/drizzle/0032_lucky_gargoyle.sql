ALTER TABLE "workspace" ADD COLUMN "merge_queue_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "merge_queue_paused_by" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_merge_queue_paused_by_user_id_fk" FOREIGN KEY ("merge_queue_paused_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
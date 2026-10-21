ALTER TABLE "feedback_entry" ADD COLUMN "from_project_id" text;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD COLUMN "from_project_title" text;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD CONSTRAINT "feedback_entry_from_project_id_container_id_fk" FOREIGN KEY ("from_project_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "feedback_entry_follow_up_idx" ON "feedback_entry" USING btree ("workspace_id","from_project_id","title") WHERE "feedback_entry"."source" = 'project';
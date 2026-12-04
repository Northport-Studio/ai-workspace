ALTER TABLE "workspace" ADD COLUMN "ask_before" jsonb DEFAULT '[{"kind":"delete-data","label":"Deleting data"},{"kind":"secrets","label":"New secrets"},{"kind":"merge","label":"Merging to main"}]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "reviewer_agent_id" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "review" jsonb;--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "agent_id" text;--> statement-breakpoint
ALTER TABLE "comment" ADD COLUMN "agent_name" text;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_agent_id_workspace_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;
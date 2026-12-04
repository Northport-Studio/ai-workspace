ALTER TABLE "workspace" ADD COLUMN "checkout_mode" text DEFAULT 'worktree' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "direct_container_id" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "checkout_mode" text;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "direct_branch" text;
ALTER TABLE "github_identity" ADD COLUMN "kept_on_runner_id" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "kept_on_runner_id" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "kept_digest" text;
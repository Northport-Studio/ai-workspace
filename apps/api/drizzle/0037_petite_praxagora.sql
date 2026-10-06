ALTER TABLE "org" ADD COLUMN "private_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "private_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "github_identity" ADD COLUMN "kept_on_runner_id" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "kept_on_runner_id" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "kept_digest" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "content_ref" text;
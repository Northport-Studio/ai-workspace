ALTER TABLE "task" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "repo_ids" text[] DEFAULT '{}' NOT NULL;
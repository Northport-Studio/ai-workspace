ALTER TABLE "canvas_sheet" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "repo_ids" jsonb;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "answer" text;
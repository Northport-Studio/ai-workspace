ALTER TABLE "workspace" ADD COLUMN "limit_cpus" real;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "limit_memory_mb" integer;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "branch" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "links" jsonb DEFAULT '[]'::jsonb NOT NULL;
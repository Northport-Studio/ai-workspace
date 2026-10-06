ALTER TABLE "workspace" ADD COLUMN "logo" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "logo_source" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "logo_ref" text;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "read_only" boolean DEFAULT false NOT NULL;
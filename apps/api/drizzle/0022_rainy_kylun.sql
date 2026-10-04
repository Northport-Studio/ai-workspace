ALTER TABLE "workspace" ADD COLUMN "auto_approve_spec" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "auto_push" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "auto_open_pr" boolean DEFAULT false NOT NULL;
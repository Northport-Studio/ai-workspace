ALTER TABLE "workspace_agent" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD COLUMN "first_for" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD COLUMN "computer" text;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD COLUMN "lead" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD COLUMN "from_rules" jsonb DEFAULT '[]'::jsonb NOT NULL;
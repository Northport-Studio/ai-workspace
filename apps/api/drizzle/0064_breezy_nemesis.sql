ALTER TABLE "workspace" ADD COLUMN "verification_depth" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "models" jsonb;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "models_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "verification_depth" text;
ALTER TABLE "workspace" ADD COLUMN "verification_depth" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "verification_depth" text;
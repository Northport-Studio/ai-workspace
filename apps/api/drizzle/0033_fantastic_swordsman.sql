ALTER TABLE "container" ADD COLUMN "criteria_open" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "criteria_accepted_at" timestamp with time zone;
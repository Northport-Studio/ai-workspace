ALTER TABLE "crew_rule_override" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "crew_rule_override" ADD COLUMN "removed" boolean DEFAULT false NOT NULL;
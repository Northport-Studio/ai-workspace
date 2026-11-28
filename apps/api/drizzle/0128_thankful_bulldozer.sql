ALTER TABLE "repo" ADD COLUMN "parent" text;--> statement-breakpoint
ALTER TABLE "repo" ADD COLUMN "pulls_to_parent" boolean DEFAULT true NOT NULL;
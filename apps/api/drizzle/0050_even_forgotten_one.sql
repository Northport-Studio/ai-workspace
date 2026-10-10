DROP INDEX "incident_page_idx";--> statement-breakpoint
DROP INDEX "incident_workspace_idx";--> statement-breakpoint
ALTER TABLE "incident" ADD COLUMN "started_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "incident_page_idx" ON "incident" USING btree ("page_id","started_at");--> statement-breakpoint
CREATE INDEX "incident_workspace_idx" ON "incident" USING btree ("workspace_id","started_at");
ALTER TABLE "mod_draft" ADD COLUMN "project_id" text GENERATED ALWAYS AS ("workspace_id") STORED;--> statement-breakpoint
ALTER TABLE "mod_install" ADD COLUMN "project_id" text GENERATED ALWAYS AS (case when "scope" = 'workspace' then "scope_id" end) STORED;--> statement-breakpoint
ALTER TABLE "mod_install" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "mod_kv" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "mod_source" ADD COLUMN "project_id" text GENERATED ALWAYS AS (case when "home" = 'workspace' then "home_id" end) STORED;--> statement-breakpoint
ALTER TABLE "mod_webhook" ADD COLUMN "project_id" text GENERATED ALWAYS AS ("workspace_id") STORED;--> statement-breakpoint
CREATE INDEX "mod_install_project_idx" ON "mod_install" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "mod_install_item_idx" ON "mod_install" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "mod_source_project_idx" ON "mod_source" USING btree ("project_id");
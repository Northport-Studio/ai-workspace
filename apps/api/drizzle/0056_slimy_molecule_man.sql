ALTER TABLE "public_host" ALTER COLUMN "container_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ALTER COLUMN "container_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hosted_instance" ALTER COLUMN "container_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "apps_domain" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "apps_preview_visibility" text DEFAULT 'team' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "stat_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "all_stats" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "public_host" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "column_access" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "public_host_workspace_app_uniq" ON "public_host" USING btree ("workspace_id","repo_id","app_name","port") WHERE "public_host"."container_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_db_credential_workspace_uniq" ON "hosted_db_credential" USING btree ("workspace_id","repo_id","app_name") WHERE "hosted_db_credential"."container_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_instance_workspace_app_uniq" ON "hosted_instance" USING btree ("workspace_id","repo_id","app_name") WHERE "hosted_instance"."container_id" is null;
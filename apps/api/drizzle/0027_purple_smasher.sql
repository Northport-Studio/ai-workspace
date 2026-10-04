CREATE TABLE "app_config" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text,
	"container_id" text,
	"repo_id" text NOT NULL,
	"name" text NOT NULL,
	"spec" jsonb NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_env" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text,
	"repo_id" text,
	"app_name" text,
	"name" text NOT NULL,
	"value" text,
	"secret" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hosted_db_credential" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"app_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hosted_instance" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"app_name" text NOT NULL,
	"hoster_id" text NOT NULL,
	"subdomain" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"source_sha" text,
	"urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"started_by" text,
	"last_activity_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "apps_hoster_id" text;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_hoster_id_hoster_id_fk" FOREIGN KEY ("hoster_id") REFERENCES "public"."hoster"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_config_owner_uniq" ON "app_config" USING btree ("scope",coalesce("container_id", "workspace_id", "org_id"),"repo_id","name");--> statement-breakpoint
CREATE INDEX "app_config_workspace_idx" ON "app_config" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "app_config_container_idx" ON "app_config" USING btree ("container_id");--> statement-breakpoint
CREATE INDEX "app_env_workspace_idx" ON "app_env" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "app_env_container_idx" ON "app_env" USING btree ("container_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_db_credential_uniq" ON "hosted_db_credential" USING btree ("container_id","repo_id","app_name");--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_instance_app_uniq" ON "hosted_instance" USING btree ("container_id","repo_id","app_name");--> statement-breakpoint
CREATE INDEX "hosted_instance_hoster_idx" ON "hosted_instance" USING btree ("hoster_id");--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_apps_hoster_id_hoster_id_fk" FOREIGN KEY ("apps_hoster_id") REFERENCES "public"."hoster"("id") ON DELETE set null ON UPDATE no action;
CREATE TABLE "app_environment" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_environment_source" (
	"environment_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"branch" text,
	"head_sha" text,
	"gone_at" timestamp with time zone,
	CONSTRAINT "app_environment_source_environment_id_repo_id_pk" PRIMARY KEY("environment_id","repo_id")
);
--> statement-breakpoint
DROP INDEX "public_host_workspace_app_uniq";--> statement-breakpoint
DROP INDEX "hosted_db_credential_workspace_uniq";--> statement-breakpoint
DROP INDEX "hosted_instance_workspace_app_uniq";--> statement-breakpoint
ALTER TABLE "public_host" ADD COLUMN "environment_id" text;--> statement-breakpoint
ALTER TABLE "app_env" ADD COLUMN "environment_id" text;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD COLUMN "environment_id" text;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD COLUMN "environment_id" text;--> statement-breakpoint
ALTER TABLE "app_environment" ADD CONSTRAINT "app_environment_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_environment" ADD CONSTRAINT "app_environment_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_environment" ADD CONSTRAINT "app_environment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_environment_source" ADD CONSTRAINT "app_environment_source_environment_id_app_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."app_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_environment_source" ADD CONSTRAINT "app_environment_source_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_environment_slug_uniq" ON "app_environment" USING btree ("workspace_id","slug");--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_environment_id_app_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."app_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_environment_id_app_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."app_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_environment_id_app_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."app_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_environment_id_app_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."app_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "public_host_environment_app_uniq" ON "public_host" USING btree ("environment_id","repo_id","app_name","port") WHERE "public_host"."environment_id" is not null;--> statement-breakpoint
CREATE INDEX "app_env_environment_idx" ON "app_env" USING btree ("environment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_db_credential_environment_uniq" ON "hosted_db_credential" USING btree ("environment_id","repo_id","app_name") WHERE "hosted_db_credential"."environment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_instance_environment_app_uniq" ON "hosted_instance" USING btree ("environment_id","repo_id","app_name") WHERE "hosted_instance"."environment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "public_host_workspace_app_uniq" ON "public_host" USING btree ("workspace_id","repo_id","app_name","port") WHERE "public_host"."container_id" is null and "public_host"."environment_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_db_credential_workspace_uniq" ON "hosted_db_credential" USING btree ("workspace_id","repo_id","app_name") WHERE "hosted_db_credential"."container_id" is null and "hosted_db_credential"."environment_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_instance_workspace_app_uniq" ON "hosted_instance" USING btree ("workspace_id","repo_id","app_name") WHERE "hosted_instance"."container_id" is null and "hosted_instance"."environment_id" is null;
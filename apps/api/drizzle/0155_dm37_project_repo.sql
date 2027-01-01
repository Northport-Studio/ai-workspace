CREATE TABLE "repo_access_request" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"reminded_at" timestamp with time zone,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repo_access_request_once" UNIQUE("project_id","repo_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_repo" RENAME TO "project_repo";--> statement-breakpoint
ALTER TABLE "project_repo" DROP CONSTRAINT "workspace_repo_workspace_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "project_repo" DROP CONSTRAINT "workspace_repo_repo_id_repo_id_fk";
--> statement-breakpoint
ALTER TABLE "project_repo" DROP CONSTRAINT "workspace_repo_synced_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "project_repo" DROP CONSTRAINT "workspace_repo_workspace_id_repo_id_pk";--> statement-breakpoint
ALTER TABLE "project_repo" ADD CONSTRAINT "project_repo_workspace_id_repo_id_pk" PRIMARY KEY("workspace_id","repo_id");--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "edit_requires_own_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repo" ADD COLUMN "added_via_connection_id" text;--> statement-breakpoint
ALTER TABLE "repo" ADD COLUMN "added_via_installation_id" text;--> statement-breakpoint
ALTER TABLE "project_repo" ADD COLUMN "connection_id" text;--> statement-breakpoint
ALTER TABLE "project_repo" ADD COLUMN "mode" text DEFAULT 'edit' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_repo" ADD COLUMN "fork_full_name" text;--> statement-breakpoint
ALTER TABLE "project_repo" ADD COLUMN "edit_requires_own_access" boolean;--> statement-breakpoint
ALTER TABLE "project_repo" ADD COLUMN "is_main" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repo_access_request" ADD CONSTRAINT "repo_access_request_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_access_request" ADD CONSTRAINT "repo_access_request_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_access_request" ADD CONSTRAINT "repo_access_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_access_request" ADD CONSTRAINT "repo_access_request_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "repo_access_request_project_idx" ON "repo_access_request" USING btree ("project_id","state");--> statement-breakpoint
ALTER TABLE "repo" ADD CONSTRAINT "repo_added_via_connection_id_github_connection_id_fk" FOREIGN KEY ("added_via_connection_id") REFERENCES "public"."github_connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo" ADD CONSTRAINT "repo_added_via_installation_id_github_installation_id_fk" FOREIGN KEY ("added_via_installation_id") REFERENCES "public"."github_installation"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_repo" ADD CONSTRAINT "project_repo_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_repo" ADD CONSTRAINT "project_repo_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_repo" ADD CONSTRAINT "project_repo_synced_by_user_id_fk" FOREIGN KEY ("synced_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_repo" ADD CONSTRAINT "project_repo_connection_id_github_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."github_connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Hand-added (DM37): a repository marked read-only keeps being one under the new `mode`.
UPDATE "project_repo" SET "mode" = 'read_only' WHERE "read_only" = true;

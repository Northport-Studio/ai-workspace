CREATE TABLE "action" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"current_version_id" text,
	"tool_name" text NOT NULL,
	"tool_enabled" boolean DEFAULT false NOT NULL,
	"tool_description" text DEFAULT '' NOT NULL,
	"tool_access" text DEFAULT 'all' NOT NULL,
	"tool_projects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tool_chats" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"runner_id" text,
	"paused_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"live_at" timestamp with time zone,
	"container_id" text,
	"draft_by" text,
	"draft_branch" text,
	"chat_id" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_folder" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"path" text NOT NULL,
	"holds" text,
	"keep" jsonb,
	"bytes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_run" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"action_id" text NOT NULL,
	"version_id" text NOT NULL,
	"number" integer NOT NULL,
	"status" text NOT NULL,
	"waiting_for" text,
	"waiting_label" text,
	"step_index" integer,
	"preview" boolean DEFAULT false NOT NULL,
	"triggered_by" text NOT NULL,
	"started_by" text,
	"caller_container_id" text,
	"caller_chat_id" text,
	"parent_run_id" text,
	"from_run_id" text,
	"from_step" text,
	"skip" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"label" text,
	"inputs" jsonb NOT NULL,
	"outputs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"repos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"diagnosis" jsonb,
	"runner_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "action_secret" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"scope" text NOT NULL,
	"action_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"step_ref" text,
	"empty" boolean DEFAULT true NOT NULL,
	"asked_by_chat_id" text,
	"set_by" text,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"git_enabled" boolean DEFAULT false NOT NULL,
	"remote_repo" text,
	"branch" text DEFAULT 'main' NOT NULL,
	"inbound" text DEFAULT 'apply_after_review' NOT NULL,
	"runner_id" text,
	"max_parallel" integer DEFAULT 3 NOT NULL,
	"keep_runs_days" integer DEFAULT 30 NOT NULL,
	"agents_may_edit" boolean DEFAULT true NOT NULL,
	"notify_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pushed_at" timestamp with time zone,
	"push_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_step_result" (
	"workspace_id" text NOT NULL,
	"run_id" text NOT NULL,
	"step_id" text NOT NULL,
	"index" integer NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone,
	"duration_ms" integer,
	"exit_code" integer,
	"summary" text,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"log" text,
	"waiting_label" text,
	"approved_by" text,
	"child_run_id" text,
	"outputs" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_tool" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"version" text,
	"install_script" text NOT NULL,
	"source" text,
	"cached_on" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_trigger" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"action_id" text NOT NULL,
	"kind" text NOT NULL,
	"config" jsonb NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_seen" text
);
--> statement-breakpoint
CREATE TABLE "action_version" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"action_id" text NOT NULL,
	"number" integer,
	"status" text NOT NULL,
	"branch" text NOT NULL,
	"commit_sha" text NOT NULL,
	"manifest" jsonb,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text,
	"files_changed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"by_user_id" text,
	"by_agent" text,
	"chat_id" text,
	"from_run_id" text,
	"test_run_id" text,
	"applied_by" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_folder" ADD CONSTRAINT "action_folder_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_action_id_action_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."action"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_version_id_action_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."action_version"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_caller_container_id_container_id_fk" FOREIGN KEY ("caller_container_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_secret" ADD CONSTRAINT "action_secret_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_secret" ADD CONSTRAINT "action_secret_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_secret" ADD CONSTRAINT "action_secret_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_settings" ADD CONSTRAINT "action_settings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_settings" ADD CONSTRAINT "action_settings_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_step_result" ADD CONSTRAINT "action_step_result_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_step_result" ADD CONSTRAINT "action_step_result_run_id_action_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."action_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_step_result" ADD CONSTRAINT "action_step_result_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_tool" ADD CONSTRAINT "action_tool_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_trigger" ADD CONSTRAINT "action_trigger_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_trigger" ADD CONSTRAINT "action_trigger_action_id_action_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."action"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_version" ADD CONSTRAINT "action_version_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_version" ADD CONSTRAINT "action_version_action_id_action_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."action"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_version" ADD CONSTRAINT "action_version_by_user_id_user_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_version" ADD CONSTRAINT "action_version_applied_by_user_id_fk" FOREIGN KEY ("applied_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "action_slug_uniq" ON "action" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "action_tool_name_uniq" ON "action" USING btree ("workspace_id","tool_name");--> statement-breakpoint
CREATE INDEX "action_workspace_idx" ON "action" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "action_folder_path_uniq" ON "action_folder" USING btree ("workspace_id","path");--> statement-breakpoint
CREATE UNIQUE INDEX "action_run_number_uniq" ON "action_run" USING btree ("action_id","number");--> statement-breakpoint
CREATE INDEX "action_run_workspace_idx" ON "action_run" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "action_run_status_idx" ON "action_run" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "action_secret_name_uniq" ON "action_secret" USING btree ("workspace_id","name","scope","step_ref");--> statement-breakpoint
CREATE INDEX "action_secret_workspace_idx" ON "action_secret" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "action_step_result_uniq" ON "action_step_result" USING btree ("run_id","step_id");--> statement-breakpoint
CREATE INDEX "action_step_result_workspace_idx" ON "action_step_result" USING btree ("workspace_id","run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "action_toolbox_name_uniq" ON "action_tool" USING btree ("workspace_id","name");--> statement-breakpoint
CREATE INDEX "action_trigger_workspace_idx" ON "action_trigger" USING btree ("workspace_id","action_id");--> statement-breakpoint
CREATE INDEX "action_trigger_due_idx" ON "action_trigger" USING btree ("kind","next_run_at");--> statement-breakpoint
CREATE INDEX "action_version_action_idx" ON "action_version" USING btree ("workspace_id","action_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "action_version_number_uniq" ON "action_version" USING btree ("action_id","number");
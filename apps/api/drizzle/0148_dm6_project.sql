CREATE TABLE "project_key_history" (
	"project_id" text NOT NULL,
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"until" timestamp with time zone NOT NULL,
	CONSTRAINT "project_key_history_project_id_key_pk" PRIMARY KEY("project_id","key")
);
--> statement-breakpoint
ALTER TABLE "workspace" RENAME TO "project";--> statement-breakpoint
ALTER TABLE "workspace_member" RENAME TO "project_member";--> statement-breakpoint
ALTER TABLE "canvas_sheet" DROP CONSTRAINT "canvas_sheet_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "workspace_org_id_org_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "workspace_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "workspace_merge_queue_paused_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "workspace_apps_runner_id_runner_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "workspace_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "project_member" DROP CONSTRAINT "workspace_member_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "project_member" DROP CONSTRAINT "workspace_member_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_repo" DROP CONSTRAINT "workspace_repo_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_account_workspace" DROP CONSTRAINT "agent_account_workspace_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "box_oom_kill" DROP CONSTRAINT "box_oom_kill_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "chat" DROP CONSTRAINT "chat_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "container" DROP CONSTRAINT "container_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "crew_rule" DROP CONSTRAINT "crew_rule_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "doc_edit" DROP CONSTRAINT "doc_edit_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "doc_pending" DROP CONSTRAINT "doc_pending_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "feedback" DROP CONSTRAINT "feedback_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "merge_queue_item" DROP CONSTRAINT "merge_queue_item_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "notification" DROP CONSTRAINT "notification_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_agent" DROP CONSTRAINT "workspace_agent_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "file_conflict" DROP CONSTRAINT "file_conflict_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "public_host" DROP CONSTRAINT "public_host_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "published_port" DROP CONSTRAINT "published_port_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "comment_thread" DROP CONSTRAINT "comment_thread_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "entity_link" DROP CONSTRAINT "entity_link_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "app_config" DROP CONSTRAINT "app_config_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "app_env" DROP CONSTRAINT "app_env_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "app_environment" DROP CONSTRAINT "app_environment_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "hosted_db_credential" DROP CONSTRAINT "hosted_db_credential_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "hosted_instance" DROP CONSTRAINT "hosted_instance_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "test_baseline" DROP CONSTRAINT "test_baseline_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "test_config" DROP CONSTRAINT "test_config_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "test_run_result" DROP CONSTRAINT "test_run_result_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "cron_monitor" DROP CONSTRAINT "cron_monitor_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "flow" DROP CONSTRAINT "flow_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "flow_run" DROP CONSTRAINT "flow_run_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "insight_board" DROP CONSTRAINT "insight_board_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "insight_source" DROP CONSTRAINT "insight_source_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "monitor_alert" DROP CONSTRAINT "monitor_alert_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "monitor_alert_channel" DROP CONSTRAINT "monitor_alert_channel_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "monitor_environment" DROP CONSTRAINT "monitor_environment_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "monitor_settings" DROP CONSTRAINT "monitor_settings_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "monitor_source" DROP CONSTRAINT "monitor_source_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action" DROP CONSTRAINT "action_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_folder" DROP CONSTRAINT "action_folder_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_run" DROP CONSTRAINT "action_run_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_secret" DROP CONSTRAINT "action_secret_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_settings" DROP CONSTRAINT "action_settings_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_step_result" DROP CONSTRAINT "action_step_result_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_tool" DROP CONSTRAINT "action_tool_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_trigger" DROP CONSTRAINT "action_trigger_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "action_version" DROP CONSTRAINT "action_version_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "incident" DROP CONSTRAINT "incident_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "status_page" DROP CONSTRAINT "status_page_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "feedback_entry" DROP CONSTRAINT "feedback_entry_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "feedback_form" DROP CONSTRAINT "feedback_form_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "goal" DROP CONSTRAINT "goal_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "doc_share" DROP CONSTRAINT "doc_share_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "remote_run" DROP CONSTRAINT "remote_run_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_runner" DROP CONSTRAINT "workspace_runner_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "search_document" DROP CONSTRAINT "search_document_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_proposal" DROP CONSTRAINT "agent_proposal_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "conversation" DROP CONSTRAINT "conversation_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "entity_activity" DROP CONSTRAINT "entity_activity_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "subscription" DROP CONSTRAINT "subscription_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "cycle" DROP CONSTRAINT "cycle_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "calendar_entry" DROP CONSTRAINT "calendar_entry_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "entity" DROP CONSTRAINT "entity_workspace_id_workspace_id_fk";
--> statement-breakpoint
ALTER TABLE "project_member" DROP CONSTRAINT "workspace_member_workspace_id_user_id_pk";--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id");--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "colour" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "item_seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "layout_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "migration_state" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_key_history" ADD CONSTRAINT "project_key_history_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_key_history" ADD CONSTRAINT "project_key_history_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_key_history_org_key_idx" ON "project_key_history" USING btree ("org_id","key");--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD CONSTRAINT "canvas_sheet_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_merge_queue_paused_by_user_id_fk" FOREIGN KEY ("merge_queue_paused_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_apps_runner_id_runner_id_fk" FOREIGN KEY ("apps_runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD CONSTRAINT "workspace_repo_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD CONSTRAINT "agent_account_workspace_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "box_oom_kill" ADD CONSTRAINT "box_oom_kill_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "container" ADD CONSTRAINT "container_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD CONSTRAINT "crew_rule_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD CONSTRAINT "doc_edit_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_pending" ADD CONSTRAINT "doc_pending_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD CONSTRAINT "merge_queue_item_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD CONSTRAINT "workspace_agent_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_conflict" ADD CONSTRAINT "file_conflict_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD CONSTRAINT "comment_thread_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_link" ADD CONSTRAINT "entity_link_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_config" ADD CONSTRAINT "app_config_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_env" ADD CONSTRAINT "app_env_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_environment" ADD CONSTRAINT "app_environment_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_db_credential" ADD CONSTRAINT "hosted_db_credential_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_baseline" ADD CONSTRAINT "test_baseline_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_config" ADD CONSTRAINT "test_config_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_run_result" ADD CONSTRAINT "test_run_result_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD CONSTRAINT "cron_monitor_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_source" ADD CONSTRAINT "insight_source_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_alert" ADD CONSTRAINT "monitor_alert_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_alert_channel" ADD CONSTRAINT "monitor_alert_channel_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD CONSTRAINT "monitor_environment_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_settings" ADD CONSTRAINT "monitor_settings_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_source" ADD CONSTRAINT "monitor_source_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_folder" ADD CONSTRAINT "action_folder_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_run" ADD CONSTRAINT "action_run_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_secret" ADD CONSTRAINT "action_secret_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_settings" ADD CONSTRAINT "action_settings_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_step_result" ADD CONSTRAINT "action_step_result_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_tool" ADD CONSTRAINT "action_tool_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_trigger" ADD CONSTRAINT "action_trigger_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_version" ADD CONSTRAINT "action_version_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident" ADD CONSTRAINT "incident_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_page" ADD CONSTRAINT "status_page_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD CONSTRAINT "feedback_entry_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_form" ADD CONSTRAINT "feedback_form_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_share" ADD CONSTRAINT "doc_share_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_document" ADD CONSTRAINT "search_document_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_proposal" ADD CONSTRAINT "agent_proposal_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_activity" ADD CONSTRAINT "entity_activity_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle" ADD CONSTRAINT "cycle_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_entry" ADD CONSTRAINT "calendar_entry_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "entity_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_org_key" UNIQUE("org_id","key");--> statement-breakpoint
-- Hand-added backfills (DM6): item numbers continue from the highest task number, and each project gets a stable colour.
UPDATE "project" SET "item_seq" = COALESCE((SELECT max("number") FROM "task" WHERE "task"."workspace_id" = "project"."id"), 0);--> statement-breakpoint
UPDATE "project" SET "colour" = (ARRAY['red','orange','amber','green','teal','blue','violet','pink','grey'])[1 + (abs(hashtext("id")) % 9)];

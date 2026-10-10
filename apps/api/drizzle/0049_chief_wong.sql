CREATE TABLE "cron_execution" (
	"id" text PRIMARY KEY NOT NULL,
	"monitor_id" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"slow" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cron_monitor" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"ping_token" text NOT NULL,
	"schedule" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"grace_seconds" integer DEFAULT 300 NOT NULL,
	"max_runtime_seconds" integer,
	"active" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"last_ping_at" timestamp with time zone,
	"next_expected_at" timestamp with time zone,
	"alerts" jsonb NOT NULL,
	"alert_state" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cron_monitor_ping_token_unique" UNIQUE("ping_token")
);
--> statement-breakpoint
CREATE TABLE "cron_ping" (
	"id" text PRIMARY KEY NOT NULL,
	"monitor_id" text NOT NULL,
	"kind" text NOT NULL,
	"duration_ms" integer,
	"payload" text,
	"source_ip" text,
	"execution_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flow" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"schedule" text,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"environment_id" text,
	"webhook_token" text NOT NULL,
	"next_run_at" timestamp with time zone,
	"alerts" jsonb NOT NULL,
	"alert_state" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flow_webhook_token_unique" UNIQUE("webhook_token")
);
--> statement-breakpoint
CREATE TABLE "flow_run" (
	"id" text PRIMARY KEY NOT NULL,
	"flow_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"status" text NOT NULL,
	"triggered_by" text NOT NULL,
	"triggered_by_user" text,
	"environment_id" text,
	"runner_id" text,
	"reason" text,
	"slot" timestamp with time zone,
	"duration_ms" integer,
	"response_time_ms" integer,
	"failed_step" integer,
	"step_count" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "flow_step_result" (
	"run_id" text NOT NULL,
	"index" integer NOT NULL,
	"result" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_board" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"refresh_minutes" integer,
	"last_refreshed_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_card" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"question" text NOT NULL,
	"title" text NOT NULL,
	"sql" text NOT NULL,
	"viz" text NOT NULL,
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"agent" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_snapshot" (
	"id" text PRIMARY KEY NOT NULL,
	"card_id" text NOT NULL,
	"result" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_source" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"display" text NOT NULL,
	"ssl_mode" text DEFAULT 'require' NOT NULL,
	"allow_self_signed" boolean DEFAULT false NOT NULL,
	"table_structure" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"introspected_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_alert" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"monitor_kind" text NOT NULL,
	"monitor_id" text NOT NULL,
	"monitor_name" text NOT NULL,
	"event" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_alert_channel" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"target" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_env_var" (
	"id" text PRIMARY KEY NOT NULL,
	"environment_id" text NOT NULL,
	"name" text NOT NULL,
	"value" text,
	"secret" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_environment" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"run_retention_days" integer DEFAULT 30 NOT NULL,
	"runner_offline_since" timestamp with time zone,
	"runner_offline_alerted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'investigating' NOT NULL,
	"impact" text DEFAULT 'minor' NOT NULL,
	"component_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published" boolean DEFAULT true NOT NULL,
	"auto_created" boolean DEFAULT false NOT NULL,
	"auto_monitor_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"resolve_proposed_at" timestamp with time zone,
	"human_edited" boolean DEFAULT false NOT NULL,
	"internal_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_draft" (
	"id" text PRIMARY KEY NOT NULL,
	"incident_id" text NOT NULL,
	"evidence_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"draft" jsonb,
	"dropped" integer DEFAULT 0 NOT NULL,
	"error" text,
	"agent" text,
	"model" text,
	"requested_by" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_evidence" (
	"id" text PRIMARY KEY NOT NULL,
	"incident_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"items" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_postmortem" (
	"id" text PRIMARY KEY NOT NULL,
	"incident_id" text NOT NULL,
	"summary" text,
	"impact" text,
	"root_cause" text,
	"contributing_factors" text,
	"resolution" text,
	"lessons" text,
	"action_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incident_postmortem_incident_id_unique" UNIQUE("incident_id")
);
--> statement-breakpoint
CREATE TABLE "incident_update" (
	"id" text PRIMARY KEY NOT NULL,
	"incident_id" text NOT NULL,
	"status" text NOT NULL,
	"body" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_window" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"component_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"notified_start_at" timestamp with time zone,
	"notified_end_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "status_component" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL,
	"flow_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cron_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "status_notification" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"source_key" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"href" text NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"cursor" text,
	"sent" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "status_page" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"published" boolean DEFAULT false NOT NULL,
	"subscriptions_enabled" boolean DEFAULT false NOT NULL,
	"auto_incident_mode" text DEFAULT 'draft' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "status_page_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "status_subscriber" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"email" text NOT NULL,
	"confirm_token_hash" text,
	"unsubscribe_token_hash" text NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirm_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "status_subscriber_confirm_token_hash_unique" UNIQUE("confirm_token_hash"),
	CONSTRAINT "status_subscriber_unsubscribe_token_hash_unique" UNIQUE("unsubscribe_token_hash")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "email_monitors" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "plan_interval" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "billing_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "plan_renews_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "over_seats_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cron_execution" ADD CONSTRAINT "cron_execution_monitor_id_cron_monitor_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."cron_monitor"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD CONSTRAINT "cron_monitor_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD CONSTRAINT "cron_monitor_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD CONSTRAINT "cron_monitor_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_ping" ADD CONSTRAINT "cron_ping_monitor_id_cron_monitor_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."cron_monitor"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_environment_id_monitor_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."monitor_environment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_flow_id_flow_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."flow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_triggered_by_user_user_id_fk" FOREIGN KEY ("triggered_by_user") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_environment_id_monitor_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."monitor_environment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_run" ADD CONSTRAINT "flow_run_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_step_result" ADD CONSTRAINT "flow_step_result_run_id_flow_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."flow_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_source_id_insight_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."insight_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_card" ADD CONSTRAINT "insight_card_board_id_insight_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."insight_board"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_card" ADD CONSTRAINT "insight_card_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_snapshot" ADD CONSTRAINT "insight_snapshot_card_id_insight_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."insight_card"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_source" ADD CONSTRAINT "insight_source_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_source" ADD CONSTRAINT "insight_source_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_source" ADD CONSTRAINT "insight_source_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_alert" ADD CONSTRAINT "monitor_alert_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_alert_channel" ADD CONSTRAINT "monitor_alert_channel_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_alert_channel" ADD CONSTRAINT "monitor_alert_channel_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_env_var" ADD CONSTRAINT "monitor_env_var_environment_id_monitor_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."monitor_environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_env_var" ADD CONSTRAINT "monitor_env_var_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD CONSTRAINT "monitor_environment_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD CONSTRAINT "monitor_environment_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_settings" ADD CONSTRAINT "monitor_settings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident" ADD CONSTRAINT "incident_page_id_status_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."status_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident" ADD CONSTRAINT "incident_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident" ADD CONSTRAINT "incident_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_draft" ADD CONSTRAINT "incident_draft_incident_id_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_draft" ADD CONSTRAINT "incident_draft_evidence_id_incident_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."incident_evidence"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_draft" ADD CONSTRAINT "incident_draft_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_draft" ADD CONSTRAINT "incident_draft_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_evidence" ADD CONSTRAINT "incident_evidence_incident_id_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_postmortem" ADD CONSTRAINT "incident_postmortem_incident_id_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_postmortem" ADD CONSTRAINT "incident_postmortem_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_update" ADD CONSTRAINT "incident_update_incident_id_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_update" ADD CONSTRAINT "incident_update_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_window" ADD CONSTRAINT "maintenance_window_page_id_status_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."status_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_window" ADD CONSTRAINT "maintenance_window_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_component" ADD CONSTRAINT "status_component_page_id_status_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."status_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_notification" ADD CONSTRAINT "status_notification_page_id_status_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."status_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_page" ADD CONSTRAINT "status_page_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_page" ADD CONSTRAINT "status_page_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_page" ADD CONSTRAINT "status_page_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_subscriber" ADD CONSTRAINT "status_subscriber_page_id_status_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."status_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cron_execution_monitor_idx" ON "cron_execution" USING btree ("monitor_id","created_at");--> statement-breakpoint
CREATE INDEX "cron_monitor_workspace_idx" ON "cron_monitor" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "cron_monitor_due_idx" ON "cron_monitor" USING btree ("active","next_expected_at");--> statement-breakpoint
CREATE INDEX "cron_ping_monitor_idx" ON "cron_ping" USING btree ("monitor_id","received_at");--> statement-breakpoint
CREATE INDEX "flow_workspace_idx" ON "flow" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "flow_due_idx" ON "flow" USING btree ("active","next_run_at");--> statement-breakpoint
CREATE INDEX "flow_run_flow_idx" ON "flow_run" USING btree ("flow_id","started_at");--> statement-breakpoint
CREATE INDEX "flow_run_workspace_idx" ON "flow_run" USING btree ("workspace_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "flow_run_slot_uniq" ON "flow_run" USING btree ("flow_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "flow_step_result_uniq" ON "flow_step_result" USING btree ("run_id","index");--> statement-breakpoint
CREATE INDEX "insight_board_workspace_idx" ON "insight_board" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "insight_card_board_idx" ON "insight_card" USING btree ("board_id");--> statement-breakpoint
CREATE INDEX "insight_snapshot_card_idx" ON "insight_snapshot" USING btree ("card_id","created_at");--> statement-breakpoint
CREATE INDEX "insight_source_workspace_idx" ON "insight_source" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "monitor_alert_workspace_idx" ON "monitor_alert" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "monitor_alert_monitor_idx" ON "monitor_alert" USING btree ("monitor_id","created_at");--> statement-breakpoint
CREATE INDEX "monitor_alert_channel_workspace_idx" ON "monitor_alert_channel" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_env_var_name_uniq" ON "monitor_env_var" USING btree ("environment_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_environment_name_uniq" ON "monitor_environment" USING btree ("workspace_id","name");--> statement-breakpoint
CREATE INDEX "monitor_environment_workspace_idx" ON "monitor_environment" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "incident_page_idx" ON "incident" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_workspace_idx" ON "incident" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_draft_incident_idx" ON "incident_draft" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_evidence_incident_idx" ON "incident_evidence" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_update_incident_idx" ON "incident_update" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "maintenance_window_page_idx" ON "maintenance_window" USING btree ("page_id","starts_at");--> statement-breakpoint
CREATE INDEX "status_component_page_idx" ON "status_component" USING btree ("page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "status_notification_source_uniq" ON "status_notification" USING btree ("page_id","source_key");--> statement-breakpoint
CREATE INDEX "status_notification_state_idx" ON "status_notification" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "status_page_workspace_idx" ON "status_page" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "status_subscriber_page_email_uniq" ON "status_subscriber" USING btree ("page_id","email");--> statement-breakpoint
ALTER TABLE "org" ADD CONSTRAINT "org_stripe_customer_id_unique" UNIQUE("stripe_customer_id");
CREATE TABLE "monitor_source" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"monitor_kind" text NOT NULL,
	"monitor_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"path" text NOT NULL,
	"linked_blob" text,
	"current_blob" text,
	"gone" boolean DEFAULT false NOT NULL,
	"commit_sha" text,
	"commit_author" text,
	"commit_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "quick_start_hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "block_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "sheet_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "block_title" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "spec_block_id" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "source_sheet_id" text;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD COLUMN "live_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD COLUMN "container_id" text;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "flow" ADD COLUMN "live_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "flow" ADD COLUMN "container_id" text;--> statement-breakpoint
ALTER TABLE "flow" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "insight_board" ADD COLUMN "holder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "insight_board" ADD COLUMN "sheet_id" text;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "status" text DEFAULT 'approved' NOT NULL;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "proposal" jsonb;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "asked_question" text;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "block_id" text;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "refresh_minutes" integer;--> statement-breakpoint
ALTER TABLE "insight_card" ADD COLUMN "last_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "monitor_env_var" ADD COLUMN "empty" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD COLUMN "live_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD COLUMN "container_id" text;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "monitor_source" ADD CONSTRAINT "monitor_source_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_source" ADD CONSTRAINT "monitor_source_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_source" ADD CONSTRAINT "monitor_source_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_source_uniq" ON "monitor_source" USING btree ("monitor_kind","monitor_id","repo_id","path");--> statement-breakpoint
CREATE INDEX "monitor_source_workspace_idx" ON "monitor_source" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "monitor_source_repo_idx" ON "monitor_source" USING btree ("workspace_id","repo_id");--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cron_monitor" ADD CONSTRAINT "cron_monitor_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow" ADD CONSTRAINT "flow_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_board" ADD CONSTRAINT "insight_board_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_environment" ADD CONSTRAINT "monitor_environment_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_block_idx" ON "chat" USING btree ("workspace_id",coalesce("sheet_id", ''),"block_id") WHERE "chat"."block_id" is not null and "chat"."closed_at" is null;
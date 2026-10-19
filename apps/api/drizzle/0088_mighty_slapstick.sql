CREATE TABLE "goal" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"statement" text NOT NULL,
	"autonomy" text DEFAULT 'ask' NOT NULL,
	"always_ask" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"phase" text DEFAULT 'decisions' NOT NULL,
	"state" text DEFAULT 'running' NOT NULL,
	"paused_at" timestamp with time zone,
	"paused_by" text,
	"chat_id" text,
	"board_id" text,
	"doc_id" text,
	"repos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"health" text,
	"health_text" text,
	"health_at" timestamp with time zone,
	"design_round" integer DEFAULT 0 NOT NULL,
	"design_kept_at" timestamp with time zone,
	"created_by" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goal_change" (
	"id" text PRIMARY KEY NOT NULL,
	"goal_id" text NOT NULL,
	"chat_message_id" text,
	"turn_id" text,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"diff" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"undo" jsonb NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goal_stage" (
	"id" text PRIMARY KEY NOT NULL,
	"goal_id" text NOT NULL,
	"index" integer NOT NULL,
	"title" text NOT NULL,
	"criteria" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"state" text DEFAULT 'planned' NOT NULL,
	"container_id" text,
	"tag" text,
	"commit" text,
	"done_at" timestamp with time zone,
	"paused_at_step" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "goal_id" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "goal_stage_id" text;--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_paused_by_user_id_fk" FOREIGN KEY ("paused_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_change" ADD CONSTRAINT "goal_change_goal_id_goal_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_stage" ADD CONSTRAINT "goal_stage_goal_id_goal_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_stage" ADD CONSTRAINT "goal_stage_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goal_slug_idx" ON "goal" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "goal_chat_idx" ON "goal" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "goal_change_goal_idx" ON "goal_change" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "goal_stage_goal_idx" ON "goal_stage" USING btree ("goal_id","index");
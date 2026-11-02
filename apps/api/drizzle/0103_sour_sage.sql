CREATE TABLE "crew_rule" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"instructions" text,
	"agent_ids" jsonb NOT NULL,
	"mode" text DEFAULT 'in_order' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crew_rule_override" (
	"container_id" text NOT NULL,
	"rule_id" text NOT NULL,
	"agent_ids" jsonb,
	"mode" text,
	"instructions" text,
	CONSTRAINT "crew_rule_override_container_id_rule_id_pk" PRIMARY KEY("container_id","rule_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_agent" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"provider" text NOT NULL,
	"name" text NOT NULL,
	"model" text,
	"effort" text,
	"instructions" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_account_workspace" DROP CONSTRAINT "agent_account_workspace_provider";--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "crew_no_one_left" text DEFAULT 'ask' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "agents_may_message" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "agent_turn_limit" integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "delegate_max_children" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "delegate_max_depth" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD COLUMN "allowed_rules" jsonb;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "workspace_agent_id" text;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "rule_id" text;--> statement-breakpoint
ALTER TABLE "chat_message" ADD COLUMN "effort" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "workspace_agent_id" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "rule_id" text;--> statement-breakpoint
ALTER TABLE "crew_rule" ADD CONSTRAINT "crew_rule_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crew_rule_override" ADD CONSTRAINT "crew_rule_override_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crew_rule_override" ADD CONSTRAINT "crew_rule_override_rule_id_crew_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."crew_rule"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_agent" ADD CONSTRAINT "workspace_agent_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crew_rule_workspace_idx" ON "crew_rule" USING btree ("workspace_id","position");--> statement-breakpoint
CREATE INDEX "workspace_agent_workspace_idx" ON "workspace_agent" USING btree ("workspace_id","position");--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_workspace_agent_id_workspace_agent_id_fk" FOREIGN KEY ("workspace_agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_rule_id_crew_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."crew_rule"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD CONSTRAINT "chat_queue_workspace_agent_id_workspace_agent_id_fk" FOREIGN KEY ("workspace_agent_id") REFERENCES "public"."workspace_agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD CONSTRAINT "chat_queue_account_id_agent_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."agent_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD CONSTRAINT "chat_queue_rule_id_crew_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."crew_rule"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_account_workspace_user_idx" ON "agent_account_workspace" USING btree ("user_id","workspace_id");
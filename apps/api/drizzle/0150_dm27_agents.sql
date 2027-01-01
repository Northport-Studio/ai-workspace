CREATE TABLE "agent" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"is_crew" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_org_name" UNIQUE("org_id","name")
);
--> statement-breakpoint
CREATE TABLE "agent_default" (
	"org_id" text NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text,
	"agent_id" text NOT NULL,
	"account_id" text,
	CONSTRAINT "agent_default_scope" UNIQUE NULLS NOT DISTINCT("org_id","scope_kind","scope_id","agent_id")
);
--> statement-breakpoint
ALTER TABLE "agent_account_workspace" RENAME TO "agent_account_project";--> statement-breakpoint
ALTER TABLE "agent_account_project" DROP CONSTRAINT "agent_account_workspace_account_id_agent_account_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_account_project" DROP CONSTRAINT "agent_account_workspace_workspace_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_account_project" DROP CONSTRAINT "agent_account_workspace_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_account_project" DROP CONSTRAINT "agent_account_workspace_account_id_workspace_id_pk";--> statement-breakpoint
ALTER TABLE "agent_account_project" ADD CONSTRAINT "agent_account_project_account_id_workspace_id_pk" PRIMARY KEY("account_id","workspace_id");--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "agent_id" text;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "owner_kind" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "monthly_cap_cents" integer;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "cap_action" text DEFAULT 'pause';--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_account" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_default" ADD CONSTRAINT "agent_default_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_default" ADD CONSTRAINT "agent_default_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_default" ADD CONSTRAINT "agent_default_account_id_agent_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."agent_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account" ADD CONSTRAINT "agent_account_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_project" ADD CONSTRAINT "agent_account_project_account_id_agent_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."agent_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_project" ADD CONSTRAINT "agent_account_project_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_project" ADD CONSTRAINT "agent_account_project_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_assignee_agent_id_agent_id_fk" FOREIGN KEY ("assignee_agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;
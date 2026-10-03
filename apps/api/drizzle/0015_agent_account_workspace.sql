CREATE TABLE "agent_account_workspace" (
	"account_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_account_workspace_account_id_workspace_id_pk" PRIMARY KEY("account_id","workspace_id"),
	CONSTRAINT "agent_account_workspace_provider" UNIQUE("user_id","workspace_id","provider")
);
--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD CONSTRAINT "agent_account_workspace_account_id_agent_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."agent_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD CONSTRAINT "agent_account_workspace_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_account_workspace" ADD CONSTRAINT "agent_account_workspace_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
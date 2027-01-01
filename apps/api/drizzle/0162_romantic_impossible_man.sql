CREATE TABLE "automation" (
	"object_id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"slug" text NOT NULL,
	"kind" text DEFAULT 'workflow' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"draft" boolean DEFAULT false NOT NULL,
	"trigger" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"spec" jsonb NOT NULL,
	"next_run_at" timestamp with time zone,
	"runs_on" text,
	"owner_id" text,
	"webhook_token" text,
	"ping_token" text,
	"button" jsonb,
	"legacy_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"path" text NOT NULL,
	"bundle_state" text DEFAULT 'pending' NOT NULL,
	"bundle_error" text,
	"bundle_written_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_webhook_token_unique" UNIQUE("webhook_token"),
	CONSTRAINT "automation_ping_token_unique" UNIQUE("ping_token"),
	CONSTRAINT "automation_project_slug" UNIQUE("project_id","slug")
);
--> statement-breakpoint
CREATE TABLE "automation_version" (
	"id" text PRIMARY KEY NOT NULL,
	"object_id" text NOT NULL,
	"number" integer NOT NULL,
	"spec" jsonb NOT NULL,
	"commit_sha" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_version_number" UNIQUE("object_id","number")
);
--> statement-breakpoint
CREATE TABLE "login_vault_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"domain" text NOT NULL,
	"label" text NOT NULL,
	"sealed_name" text NOT NULL,
	"expires_at" timestamp with time zone,
	"retain_days" integer DEFAULT 90 NOT NULL,
	"last_login_at" timestamp with time zone,
	"state" text DEFAULT 'needs_login' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "login_vault_entry_org_label" UNIQUE NULLS NOT DISTINCT("org_id","project_id","label")
);
--> statement-breakpoint
CREATE TABLE "login_vault_use" (
	"entry_id" text NOT NULL,
	"object_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "login_vault_use_entry_id_object_id_pk" PRIMARY KEY("entry_id","object_id")
);
--> statement-breakpoint
ALTER TABLE "comment_thread" ADD COLUMN "object_id" text;--> statement-breakpoint
ALTER TABLE "automation" ADD CONSTRAINT "automation_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation" ADD CONSTRAINT "automation_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation" ADD CONSTRAINT "automation_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation" ADD CONSTRAINT "automation_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_version" ADD CONSTRAINT "automation_version_object_id_automation_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."automation"("object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_version" ADD CONSTRAINT "automation_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_vault_entry" ADD CONSTRAINT "login_vault_entry_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_vault_entry" ADD CONSTRAINT "login_vault_entry_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_vault_entry" ADD CONSTRAINT "login_vault_entry_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_vault_use" ADD CONSTRAINT "login_vault_use_entry_id_login_vault_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."login_vault_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_vault_use" ADD CONSTRAINT "login_vault_use_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_org_idx" ON "automation" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "automation_next_run_idx" ON "automation" USING btree ("next_run_at");--> statement-breakpoint
CREATE INDEX "automation_legacy_idx" ON "automation" USING gin ("legacy_ids");--> statement-breakpoint
CREATE INDEX "login_vault_entry_domain_idx" ON "login_vault_entry" USING btree ("org_id","domain");--> statement-breakpoint
CREATE INDEX "login_vault_use_object_idx" ON "login_vault_use" USING btree ("object_id");--> statement-breakpoint
ALTER TABLE "comment_thread" ADD CONSTRAINT "comment_thread_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_thread_object_idx" ON "comment_thread" USING btree ("object_id");
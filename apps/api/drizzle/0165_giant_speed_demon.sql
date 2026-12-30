CREATE TABLE "integration" (
	"object_id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"prompt" text NOT NULL,
	"made_by_run" text,
	"chat_id" text,
	"build_state" text DEFAULT 'idle' NOT NULL,
	"build_error" text,
	"tests_total" integer DEFAULT 0 NOT NULL,
	"tests_passed" integer DEFAULT 0 NOT NULL,
	"tests_flaky" integer DEFAULT 0 NOT NULL,
	"tests_state" text DEFAULT 'writing' NOT NULL,
	"tests_log" text,
	"tested_at" timestamp with time zone,
	"login_id" text,
	"spec" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_org_name" UNIQUE("org_id","name")
);
--> statement-breakpoint
CREATE TABLE "integration_version" (
	"id" text PRIMARY KEY NOT NULL,
	"object_id" text NOT NULL,
	"number" integer NOT NULL,
	"spec" jsonb NOT NULL,
	"prompt" text NOT NULL,
	"tests_total" integer,
	"tests_passed" integer,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_version_number" UNIQUE("object_id","number")
);
--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_made_by_run_run_id_fk" FOREIGN KEY ("made_by_run") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_login_id_login_vault_entry_id_fk" FOREIGN KEY ("login_id") REFERENCES "public"."login_vault_entry"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration" ADD CONSTRAINT "integration_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_version" ADD CONSTRAINT "integration_version_object_id_integration_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."integration"("object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_version" ADD CONSTRAINT "integration_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integration_project_idx" ON "integration" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "integration_chat_idx" ON "integration" USING btree ("chat_id");
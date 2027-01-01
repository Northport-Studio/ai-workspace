CREATE TABLE "secret_name" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"name" text NOT NULL,
	"sealed_scope" text NOT NULL,
	"sealed_owner" text NOT NULL,
	"sealed_name" text NOT NULL,
	"visibility" text DEFAULT 'owners' NOT NULL,
	"requested_by_agent_id" text,
	"requested_at" timestamp with time zone,
	"use_count" integer DEFAULT 0 NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "secret_name_org_project_name" UNIQUE NULLS NOT DISTINCT("org_id","project_id","name")
);
--> statement-breakpoint
CREATE TABLE "github_connection" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"github_id" integer NOT NULL,
	"login" text NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"secret_name" text NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_connection_user_github" UNIQUE("user_id","github_id")
);
--> statement-breakpoint
ALTER TABLE "secret_name" ADD CONSTRAINT "secret_name_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secret_name" ADD CONSTRAINT "secret_name_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_connection" ADD CONSTRAINT "github_connection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "secret_name_sealed_idx" ON "secret_name" USING btree ("sealed_scope","sealed_owner","sealed_name");--> statement-breakpoint
CREATE INDEX "github_connection_user_idx" ON "github_connection" USING btree ("user_id");--> statement-breakpoint
-- Hand-added (DM36): every GitHub identity becomes its owner's default connection. `secret_name` stays 'github', so
-- the sealed token row (user scope, name 'github') is neither moved nor rewritten. github_identity is kept.
INSERT INTO "github_connection" ("id", "user_id", "kind", "github_id", "login", "name", "email", "is_default", "secret_name", "updated_at")
SELECT 'ghc_' || replace(gen_random_uuid()::text, '-', ''), "user_id", "kind", "github_id", "login", "name", "email", true, 'github', "updated_at" FROM "github_identity"
ON CONFLICT DO NOTHING;

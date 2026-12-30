CREATE TABLE "data_migration" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text,
	"state" text DEFAULT 'pending' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"progress" jsonb,
	"error" text,
	"lease_owner" text,
	"lease_until" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_migration_name_scope" UNIQUE NULLS NOT DISTINCT("name","scope_kind","scope_id")
);
--> statement-breakpoint
CREATE TABLE "alias" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"scope_id" text,
	"old_value" text NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"target_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alias_old_value" UNIQUE NULLS NOT DISTINCT("org_id","kind","scope_id","old_value")
);
--> statement-breakpoint
ALTER TABLE "alias" ADD CONSTRAINT "alias_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_migration_state_idx" ON "data_migration" USING btree ("state");--> statement-breakpoint
CREATE INDEX "alias_target_idx" ON "alias" USING btree ("target_kind","target_id");
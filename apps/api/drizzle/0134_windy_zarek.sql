CREATE TABLE "mod_draft" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"workspace_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text NOT NULL,
	"by" text,
	"base_rev" integer NOT NULL,
	"changes" jsonb NOT NULL,
	"home" text,
	"home_id" text,
	"feedback" text,
	"decided_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mod_install" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"scope" text NOT NULL,
	"scope_id" text NOT NULL,
	"source" text NOT NULL,
	"version" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"settings" jsonb,
	"installed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mod_kv" (
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"scope" text NOT NULL,
	"scope_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mod_kv_org_id_mod_id_scope_scope_id_key_pk" PRIMARY KEY("org_id","mod_id","scope","scope_id","key")
);
--> statement-breakpoint
CREATE TABLE "mod_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"rev" integer NOT NULL,
	"files" jsonb NOT NULL,
	"message" text NOT NULL,
	"by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mod_source" (
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"home" text NOT NULL,
	"home_id" text NOT NULL,
	"files" jsonb NOT NULL,
	"rev" integer DEFAULT 1 NOT NULL,
	"copied_from" text,
	"base_version" text,
	"base_files" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mod_source_org_id_mod_id_pk" PRIMARY KEY("org_id","mod_id")
);
--> statement-breakpoint
ALTER TABLE "mod_draft" ADD CONSTRAINT "mod_draft_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_draft" ADD CONSTRAINT "mod_draft_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_install" ADD CONSTRAINT "mod_install_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_install" ADD CONSTRAINT "mod_install_installed_by_user_id_fk" FOREIGN KEY ("installed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_kv" ADD CONSTRAINT "mod_kv_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_revision" ADD CONSTRAINT "mod_revision_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_source" ADD CONSTRAINT "mod_source_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_source" ADD CONSTRAINT "mod_source_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mod_draft_mod_idx" ON "mod_draft" USING btree ("org_id","mod_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "mod_install_scope_idx" ON "mod_install" USING btree ("org_id","mod_id","scope","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mod_revision_rev_idx" ON "mod_revision" USING btree ("org_id","mod_id","rev");
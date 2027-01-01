CREATE TABLE "machine_code" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"name" text,
	"region" text,
	"created_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"runner_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_code_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "backup_subscription" (
	"org_id" text PRIMARY KEY NOT NULL,
	"size_gb" integer DEFAULT 100 NOT NULL,
	"retention_days" integer DEFAULT 30 NOT NULL,
	"status" text DEFAULT 'off' NOT NULL,
	"bucket_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_plan" (
	"org_id" text PRIMARY KEY NOT NULL,
	"plan" text DEFAULT 'beta' NOT NULL,
	"interval" text DEFAULT 'month' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"provider_customer" text,
	"provider_subscription" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_minute_charge" (
	"run_id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"period" text NOT NULL,
	"minutes" integer NOT NULL,
	"on_box" boolean DEFAULT false NOT NULL,
	"charged_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_minute_usage" (
	"org_id" text NOT NULL,
	"period" text NOT NULL,
	"minutes" integer DEFAULT 0 NOT NULL,
	"box_minutes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "run_minute_usage_org_id_period_pk" PRIMARY KEY("org_id","period")
);
--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "storage_fill_policy" text DEFAULT 'keep_newest' NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "storage_warn_gb" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "on_demand_keep_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "cellular_sync" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "disk_total_bytes" bigint;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "disk_free_bytes" bigint;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "disk_reported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "region" text;--> statement-breakpoint
ALTER TABLE "machine" ADD COLUMN "low_space_warned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine_org" ADD COLUMN "copy_mode" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_project" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine_code" ADD CONSTRAINT "machine_code_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_code" ADD CONSTRAINT "machine_code_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_code" ADD CONSTRAINT "machine_code_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_subscription" ADD CONSTRAINT "backup_subscription_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_subscription" ADD CONSTRAINT "backup_subscription_bucket_id_storage_bucket_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."storage_bucket"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_plan" ADD CONSTRAINT "org_plan_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_minute_charge" ADD CONSTRAINT "run_minute_charge_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_minute_usage" ADD CONSTRAINT "run_minute_usage_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "machine_code_org_idx" ON "machine_code" USING btree ("org_id");--> statement-breakpoint
INSERT INTO "org_plan" ("org_id") SELECT "id" FROM "org" ON CONFLICT DO NOTHING;
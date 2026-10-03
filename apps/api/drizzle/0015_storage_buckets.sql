CREATE TABLE "storage_bucket" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"org_id" text,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"endpoint" text,
	"region" text,
	"bucket" text NOT NULL,
	"access_key_id" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"accepts_new" boolean DEFAULT true NOT NULL,
	"source" text DEFAULT 'added' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_migration" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"from_bucket_id" text,
	"to_bucket_id" text NOT NULL,
	"state" text NOT NULL,
	"copied" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "storage_bucket_id" text;--> statement-breakpoint
ALTER TABLE "storage_bucket" ADD CONSTRAINT "storage_bucket_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "storage_bucket_org_idx" ON "storage_bucket" USING btree ("org_id");
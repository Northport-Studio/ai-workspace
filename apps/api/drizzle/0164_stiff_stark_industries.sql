CREATE TABLE "project_template" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"parts" text[] NOT NULL,
	"repos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"automations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_template_org_slug" UNIQUE NULLS NOT DISTINCT("org_id","slug")
);
--> statement-breakpoint
CREATE TABLE "legacy_archive" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text,
	"project_id" text,
	"table_name" text NOT NULL,
	"row_id" text NOT NULL,
	"reason" text NOT NULL,
	"export_path" text,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legacy_archive_row" UNIQUE("table_name","row_id")
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "template_id" text;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "parts" text[] DEFAULT '{items,docs,files,prototypes,channel,automations,app,photos}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "legacy_archive_project_idx" ON "legacy_archive" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_template_id_project_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."project_template"("id") ON DELETE set null ON UPDATE no action;
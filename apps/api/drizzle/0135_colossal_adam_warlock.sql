CREATE TABLE "mod_webhook" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"mod_id" text NOT NULL,
	"system" text NOT NULL,
	"scope" text NOT NULL,
	"workspace_id" text,
	"verify" text NOT NULL,
	"header" text,
	"created_by" text,
	"last_at" timestamp with time zone,
	"fail_count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mod_source" ADD COLUMN "origin" jsonb;--> statement-breakpoint
ALTER TABLE "mod_webhook" ADD CONSTRAINT "mod_webhook_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mod_webhook" ADD CONSTRAINT "mod_webhook_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mod_webhook_mod_idx" ON "mod_webhook" USING btree ("org_id","mod_id");
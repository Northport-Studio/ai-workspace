CREATE TABLE "migration_event" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text,
	"project_id" text,
	"kind" text NOT NULL,
	"actor" text,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_migration" (
	"org_id" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"live_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "org_migration" ADD CONSTRAINT "org_migration_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "migration_event_kind_at_idx" ON "migration_event" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "migration_event_org_idx" ON "migration_event" USING btree ("org_id");
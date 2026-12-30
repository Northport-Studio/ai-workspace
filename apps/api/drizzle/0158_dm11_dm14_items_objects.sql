CREATE TABLE "object" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"kind" text NOT NULL,
	"ref_id" text NOT NULL,
	"path" text,
	"title" text,
	"icon" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "object_kind_ref" UNIQUE("org_id","kind","ref_id")
);
--> statement-breakpoint
CREATE TABLE "object_link" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"from_object_id" text NOT NULL,
	"to_object_id" text NOT NULL,
	"relation" text NOT NULL,
	"origin_object_id" text,
	"anchor" jsonb,
	"quote" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "object_link_unique" UNIQUE NULLS NOT DISTINCT("from_object_id","to_object_id","relation","origin_object_id")
);
--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "org_id" text;--> statement-breakpoint
UPDATE "item" SET "org_id" = "project"."org_id" FROM "project" WHERE "project"."id" = "item"."project_id";--> statement-breakpoint
ALTER TABLE "item" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "status" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "status_set_by" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "status_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "agent_event_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "derived_status" text DEFAULT 'planned' NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "derived_reason" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "body" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "instructions" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "flow" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "checkout_mode" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "unstarted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "cycle_goal_id" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "planned_on" date;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "effort" smallint;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "impact" smallint;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "doc_id" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "repo_ids" text[];--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "agent_pref" jsonb;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "criteria_done" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "criteria_total" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "additions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "deletions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "started_by" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "legacy_id" text;--> statement-breakpoint
ALTER TABLE "object" ADD CONSTRAINT "object_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object" ADD CONSTRAINT "object_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_link" ADD CONSTRAINT "object_link_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_link" ADD CONSTRAINT "object_link_from_object_id_object_id_fk" FOREIGN KEY ("from_object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_link" ADD CONSTRAINT "object_link_to_object_id_object_id_fk" FOREIGN KEY ("to_object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_link" ADD CONSTRAINT "object_link_origin_object_id_object_id_fk" FOREIGN KEY ("origin_object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_link" ADD CONSTRAINT "object_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "object_project_idx" ON "object" USING btree ("project_id","kind");--> statement-breakpoint
CREATE INDEX "object_link_to_idx" ON "object_link" USING btree ("to_object_id");--> statement-breakpoint
CREATE INDEX "object_link_origin_idx" ON "object_link" USING btree ("origin_object_id");--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_status_set_by_user_id_fk" FOREIGN KEY ("status_set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_cycle_goal_id_cycle_goal_id_fk" FOREIGN KEY ("cycle_goal_id") REFERENCES "public"."cycle_goal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_project_status_idx" ON "item" USING btree ("project_id","derived_status");--> statement-breakpoint
CREATE INDEX "item_org_idx" ON "item" USING btree ("org_id");--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_legacy_id_unique" UNIQUE("legacy_id");
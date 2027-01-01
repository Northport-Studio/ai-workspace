CREATE TABLE "item_queue" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"agent_account_id" text,
	"workspace_agent_id" text,
	"plan_first" boolean DEFAULT true NOT NULL,
	"mode" text DEFAULT 'work' NOT NULL,
	"run_on_machine_id" text,
	"after_item_id" text,
	"held_until" timestamp with time zone,
	"position" integer DEFAULT 0 NOT NULL,
	"requested_by" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"migrated_from" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_relation" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"from_item_id" text NOT NULL,
	"to_item_id" text NOT NULL,
	"kind" text NOT NULL,
	"gates_merge" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"migrated_from" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_relation_from_to_kind" UNIQUE("from_item_id","to_item_id","kind")
);
--> statement-breakpoint
CREATE TABLE "run" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"source_table" text NOT NULL,
	"source_id" text NOT NULL,
	"item_id" text,
	"title" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"agent_account_id" text,
	"started_by" text,
	"machine_id" text,
	"location" text,
	"queued_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration_ms" integer,
	"tests_passed" integer,
	"tests_failed" integer,
	"cost_cents" integer,
	"tokens_in" integer,
	"tokens_out" integer,
	"diagnosis" jsonb,
	"migrated_from" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "run_org_number" UNIQUE("org_id","number"),
	CONSTRAINT "run_source" UNIQUE("source_table","source_id")
);
--> statement-breakpoint
CREATE TABLE "run_annotation" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text,
	"on_date" date NOT NULL,
	"text" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "item_queue_id" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "owns_fields" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "plan_state" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "inbox_thread" ADD COLUMN "migrated_from" text;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_agent_account_id_agent_account_id_fk" FOREIGN KEY ("agent_account_id") REFERENCES "public"."agent_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_run_on_machine_id_machine_id_fk" FOREIGN KEY ("run_on_machine_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_after_item_id_item_id_fk" FOREIGN KEY ("after_item_id") REFERENCES "public"."item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_queue" ADD CONSTRAINT "item_queue_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relation" ADD CONSTRAINT "item_relation_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relation" ADD CONSTRAINT "item_relation_from_item_id_item_id_fk" FOREIGN KEY ("from_item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relation" ADD CONSTRAINT "item_relation_to_item_id_item_id_fk" FOREIGN KEY ("to_item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relation" ADD CONSTRAINT "item_relation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_agent_account_id_agent_account_id_fk" FOREIGN KEY ("agent_account_id") REFERENCES "public"."agent_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_machine_id_machine_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_annotation" ADD CONSTRAINT "run_annotation_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_annotation" ADD CONSTRAINT "run_annotation_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_annotation" ADD CONSTRAINT "run_annotation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_queue_pending_item" ON "item_queue" USING btree ("item_id") WHERE "item_queue"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "item_queue_project_idx" ON "item_queue" USING btree ("project_id","state","position");--> statement-breakpoint
CREATE INDEX "item_relation_to_idx" ON "item_relation" USING btree ("to_item_id");--> statement-breakpoint
CREATE INDEX "run_org_started_idx" ON "run" USING btree ("org_id","started_at");--> statement-breakpoint
CREATE INDEX "run_project_started_idx" ON "run" USING btree ("project_id","started_at");--> statement-breakpoint
CREATE INDEX "run_item_idx" ON "run" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "run_annotation_org_date_idx" ON "run_annotation" USING btree ("org_id","on_date");--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_thread" ADD CONSTRAINT "inbox_thread_migrated_from_unique" UNIQUE("migrated_from");
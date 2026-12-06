CREATE TABLE "plan_schedule" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"cadence" text NOT NULL,
	"every" smallint DEFAULT 1 NOT NULL,
	"weekday" smallint,
	"month_day" smallint,
	"nth" smallint,
	"anchor_on" date NOT NULL,
	"name_style" text DEFAULT 'number' NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"unfinished" text DEFAULT 'roll' NOT NULL,
	"phase_template" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cycle" ADD COLUMN "number" integer;--> statement-breakpoint
ALTER TABLE "cycle" ADD COLUMN "scheduled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cycle" ADD COLUMN "phases" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "cycle" ADD COLUMN "rolled_over_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "rolled_from_cycle_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "rolled_count" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_schedule" ADD CONSTRAINT "plan_schedule_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_schedule" ADD CONSTRAINT "plan_schedule_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_rolled_from_cycle_id_cycle_id_fk" FOREIGN KEY ("rolled_from_cycle_id") REFERENCES "public"."cycle"("id") ON DELETE set null ON UPDATE no action;
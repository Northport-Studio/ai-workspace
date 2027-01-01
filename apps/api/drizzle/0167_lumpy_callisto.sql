CREATE TABLE "automation_run" (
	"id" text PRIMARY KEY NOT NULL,
	"object_id" text NOT NULL,
	"project_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"health" text,
	"test" boolean DEFAULT false NOT NULL,
	"trigger" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"outcomes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"waiting_for" text,
	"error" text,
	"started_by" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "automation" ADD COLUMN "last_health" text;--> statement-breakpoint
ALTER TABLE "automation" ADD COLUMN "last_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "automation" ADD COLUMN "alert_state" jsonb DEFAULT '{"failStreak":0,"alerting":false,"lastAlertAt":null}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_run" ADD CONSTRAINT "automation_run_object_id_automation_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."automation"("object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_run" ADD CONSTRAINT "automation_run_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_run" ADD CONSTRAINT "automation_run_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_run_object_idx" ON "automation_run" USING btree ("object_id","started_at");--> statement-breakpoint
CREATE INDEX "automation_run_project_idx" ON "automation_run" USING btree ("project_id","started_at");
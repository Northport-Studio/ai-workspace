CREATE TABLE "remote_run_decision" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text,
	"runner_id" text,
	"runner_name" text NOT NULL,
	"remote_run_id" text,
	"choice" text NOT NULL,
	"via" text NOT NULL,
	"decided_by" text,
	"summary" text DEFAULT '' NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "remote_run" ADD COLUMN "approval" jsonb;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_remote_run_id_remote_run_id_fk" FOREIGN KEY ("remote_run_id") REFERENCES "public"."remote_run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run_decision" ADD CONSTRAINT "remote_run_decision_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "remote_run_decision_runner_idx" ON "remote_run_decision" USING btree ("runner_id","workspace_id");--> statement-breakpoint
CREATE INDEX "remote_run_decision_run_idx" ON "remote_run_decision" USING btree ("remote_run_id");
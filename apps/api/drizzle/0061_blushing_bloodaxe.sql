CREATE TABLE "test_run_result" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text,
	"repo" text DEFAULT '' NOT NULL,
	"command" text NOT NULL,
	"finished" integer,
	"run" jsonb NOT NULL,
	"ended_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "test_run_result" ADD CONSTRAINT "test_run_result_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_run_result" ADD CONSTRAINT "test_run_result_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "test_run_result_command_idx" ON "test_run_result" USING btree ("workspace_id","repo","command","ended_at");--> statement-breakpoint
CREATE INDEX "test_run_result_container_idx" ON "test_run_result" USING btree ("container_id","ended_at");
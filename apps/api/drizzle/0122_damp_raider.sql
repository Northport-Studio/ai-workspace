CREATE TABLE "remote_run" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text NOT NULL,
	"runner_id" text,
	"runner_name" text NOT NULL,
	"need_key" text NOT NULL,
	"command" text NOT NULL,
	"source_sha" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"exit_code" integer,
	"error" text,
	"log" text DEFAULT '' NOT NULL,
	"log_lines" integer DEFAULT 0 NOT NULL,
	"artifacts" jsonb,
	"screenshots" jsonb,
	"probe" boolean DEFAULT false NOT NULL,
	"started_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "runner_need_check" (
	"runner_id" text NOT NULL,
	"need_key" text NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"remote_run_id" text,
	CONSTRAINT "runner_need_check_runner_id_need_key_pk" PRIMARY KEY("runner_id","need_key")
);
--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "accepts_remote_runs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "needs" jsonb;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "remote_runner_id" text;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_run" ADD CONSTRAINT "remote_run_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_need_check" ADD CONSTRAINT "runner_need_check_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_need_check" ADD CONSTRAINT "runner_need_check_remote_run_id_remote_run_id_fk" FOREIGN KEY ("remote_run_id") REFERENCES "public"."remote_run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "remote_run_container_idx" ON "remote_run" USING btree ("container_id","created_at");--> statement-breakpoint
ALTER TABLE "container" ADD CONSTRAINT "container_remote_runner_id_runner_id_fk" FOREIGN KEY ("remote_runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;
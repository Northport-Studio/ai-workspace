CREATE TABLE "criterion_block" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"criterion" text NOT NULL,
	"base_sha" text NOT NULL,
	"failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"conflict" boolean DEFAULT false NOT NULL,
	"rechecked_sha" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_baseline" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"branch" text NOT NULL,
	"sha" text NOT NULL,
	"status" text NOT NULL,
	"failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"per_command" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "test_config" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"setup" text,
	"commands" jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_run" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"head" text,
	"dirty" boolean DEFAULT false NOT NULL,
	"base_sha" text NOT NULL,
	"failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"per_command" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "criterion_block" ADD CONSTRAINT "criterion_block_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_block" ADD CONSTRAINT "criterion_block_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_baseline" ADD CONSTRAINT "test_baseline_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_baseline" ADD CONSTRAINT "test_baseline_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_config" ADD CONSTRAINT "test_config_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_config" ADD CONSTRAINT "test_config_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_config" ADD CONSTRAINT "test_config_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_run" ADD CONSTRAINT "test_run_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_run" ADD CONSTRAINT "test_run_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "criterion_block_uniq" ON "criterion_block" USING btree ("container_id","repo_id","criterion");--> statement-breakpoint
CREATE UNIQUE INDEX "test_baseline_sha_uniq" ON "test_baseline" USING btree ("workspace_id","repo_id","sha");--> statement-breakpoint
CREATE INDEX "test_baseline_branch_idx" ON "test_baseline" USING btree ("workspace_id","repo_id","branch");--> statement-breakpoint
CREATE UNIQUE INDEX "test_config_repo_uniq" ON "test_config" USING btree ("workspace_id","repo_id");--> statement-breakpoint
CREATE INDEX "test_run_container_idx" ON "test_run" USING btree ("container_id","repo_id");
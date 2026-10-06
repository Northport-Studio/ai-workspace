CREATE TABLE "box_oom_kill" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text,
	"command" text,
	"limit_bytes" bigint,
	"peak_bytes" bigint,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "check_memory_mb" integer;--> statement-breakpoint
ALTER TABLE "box_oom_kill" ADD CONSTRAINT "box_oom_kill_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "box_oom_kill" ADD CONSTRAINT "box_oom_kill_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "box_oom_kill_workspace_at_idx" ON "box_oom_kill" USING btree ("workspace_id","at");
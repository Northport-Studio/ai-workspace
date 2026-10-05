CREATE TABLE "merge_queue_item" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text NOT NULL,
	"position" integer NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"method" text DEFAULT 'squash' NOT NULL,
	"close_after" boolean DEFAULT true NOT NULL,
	"queued_by" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"chat_id" text,
	"turn_id" text,
	"checks_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "merge_queue_wait_for_checks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD CONSTRAINT "merge_queue_item_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD CONSTRAINT "merge_queue_item_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD CONSTRAINT "merge_queue_item_queued_by_user_id_fk" FOREIGN KEY ("queued_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merge_queue_item_workspace_idx" ON "merge_queue_item" USING btree ("workspace_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "merge_queue_item_active_idx" ON "merge_queue_item" USING btree ("container_id") WHERE "merge_queue_item"."state" not in ('merged', 'removed');
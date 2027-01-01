CREATE TABLE "item" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"number" integer NOT NULL,
	"kind" text DEFAULT 'task' NOT NULL,
	"title" text NOT NULL,
	"parent_id" text,
	"status_override" text,
	"assignee_user_id" text,
	"assignee_agent_id" text,
	"account_id" text,
	"priority" integer,
	"milestone_id" text,
	"due_on" date,
	"slug" text,
	"bundle_path" text,
	"container_id" text,
	"task_id" text,
	"agent_state" text,
	"lifecycle" jsonb,
	"plan" jsonb,
	"progress" jsonb,
	"report" jsonb,
	"links" jsonb,
	"needs" jsonb,
	"review" jsonb,
	"remote_machine_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_container_id_unique" UNIQUE("container_id"),
	CONSTRAINT "item_task_id_unique" UNIQUE("task_id"),
	CONSTRAINT "item_project_number" UNIQUE("project_id","number")
);
--> statement-breakpoint
ALTER TABLE "container_attachment" RENAME TO "item_attachment";--> statement-breakpoint
ALTER TABLE "container_check" RENAME TO "item_check";--> statement-breakpoint
ALTER TABLE "container_criterion" RENAME TO "item_criterion";--> statement-breakpoint
ALTER TABLE "container_repo" RENAME TO "item_repo";--> statement-breakpoint
ALTER TABLE "item_attachment" DROP CONSTRAINT "container_attachment_container_id_container_id_fk";
--> statement-breakpoint
ALTER TABLE "item_attachment" DROP CONSTRAINT "container_attachment_attached_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "item_check" DROP CONSTRAINT "container_check_container_id_container_id_fk";
--> statement-breakpoint
ALTER TABLE "item_criterion" DROP CONSTRAINT "container_criterion_container_id_container_id_fk";
--> statement-breakpoint
ALTER TABLE "item_repo" DROP CONSTRAINT "container_repo_container_id_container_id_fk";
--> statement-breakpoint
ALTER TABLE "item_repo" DROP CONSTRAINT "container_repo_repo_id_repo_id_fk";
--> statement-breakpoint
ALTER TABLE "item_repo" DROP CONSTRAINT "container_repo_container_id_repo_id_dir_pk";--> statement-breakpoint
ALTER TABLE "item_repo" ADD CONSTRAINT "item_repo_container_id_repo_id_dir_pk" PRIMARY KEY("container_id","repo_id","dir");--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "item_attachment" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "item_check" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "item_criterion" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "item_repo" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD COLUMN "item_id" text;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_parent_id_item_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_assignee_user_id_user_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_account_id_agent_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."agent_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_milestone_id_cycle_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."cycle"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_parent_idx" ON "item" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_attachment" ADD CONSTRAINT "item_attachment_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_attachment" ADD CONSTRAINT "item_attachment_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_attachment" ADD CONSTRAINT "item_attachment_attached_by_user_id_fk" FOREIGN KEY ("attached_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_check" ADD CONSTRAINT "item_check_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_check" ADD CONSTRAINT "item_check_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_criterion" ADD CONSTRAINT "item_criterion_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_criterion" ADD CONSTRAINT "item_criterion_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_repo" ADD CONSTRAINT "item_repo_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_repo" ADD CONSTRAINT "item_repo_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_repo" ADD CONSTRAINT "item_repo_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merge_queue_item" ADD CONSTRAINT "merge_queue_item_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE cascade ON UPDATE no action;
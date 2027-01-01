CREATE TABLE "run_move" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"container_id" text,
	"run_id" text,
	"turn_id" text,
	"from_runner_id" text,
	"to_runner_id" text,
	"from_name" text NOT NULL,
	"to_name" text NOT NULL,
	"state" text DEFAULT 'requested' NOT NULL,
	"reason" text DEFAULT 'manual' NOT NULL,
	"wip_ref" text,
	"repos" jsonb,
	"cancel_requested" boolean DEFAULT false NOT NULL,
	"error" text,
	"requested_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_from_runner_id_machine_id_fk" FOREIGN KEY ("from_runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_to_runner_id_machine_id_fk" FOREIGN KEY ("to_runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_move" ADD CONSTRAINT "run_move_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "run_move_chat_idx" ON "run_move" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "run_move_workspace_idx" ON "run_move" USING btree ("workspace_id","created_at");
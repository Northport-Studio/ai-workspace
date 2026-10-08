CREATE TABLE "integration_job" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"type" text NOT NULL,
	"user_id" text NOT NULL,
	"org_id" text,
	"workspace_id" text NOT NULL,
	"container" text,
	"sheet" text,
	"near" text,
	"state" text DEFAULT 'queued' NOT NULL,
	"external_id" text,
	"prompt" text NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"block_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"key_source" text NOT NULL,
	"turn_id" text,
	"attempts" integer DEFAULT 1 NOT NULL,
	"poll_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "integration_job" ADD CONSTRAINT "integration_job_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_job" ADD CONSTRAINT "integration_job_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_job" ADD CONSTRAINT "integration_job_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integration_job_ws_idx" ON "integration_job" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "integration_job_state_idx" ON "integration_job" USING btree ("state","poll_at");
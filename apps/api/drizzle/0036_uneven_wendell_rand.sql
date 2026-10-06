CREATE TABLE "agent_limit_snapshot" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"windows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"observed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "auto_resume" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_limit_snapshot" ADD CONSTRAINT "agent_limit_snapshot_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
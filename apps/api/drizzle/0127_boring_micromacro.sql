CREATE TABLE "runner_connect" (
	"id" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"device_token_hash" text NOT NULL,
	"purpose" text NOT NULL,
	"machine" jsonb NOT NULL,
	"user_id" text,
	"registrations" jsonb,
	"denied_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"picked_up_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runner_connect_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "runner_connect_device_token_hash_unique" UNIQUE("device_token_hash")
);
--> statement-breakpoint
ALTER TABLE "runner_connect" ADD CONSTRAINT "runner_connect_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
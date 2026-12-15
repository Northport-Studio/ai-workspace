CREATE TABLE "sign_in_handoff" (
	"id" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"secret_hash" text NOT NULL,
	"user_id" text,
	"approved_at" timestamp with time zone,
	"denied_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sign_in_handoff_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "sign_in_handoff_secret_hash_unique" UNIQUE("secret_hash")
);
--> statement-breakpoint
ALTER TABLE "sign_in_handoff" ADD CONSTRAINT "sign_in_handoff_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
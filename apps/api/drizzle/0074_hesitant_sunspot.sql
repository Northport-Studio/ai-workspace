ALTER TABLE "runner" ADD COLUMN "token_rotated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "token_rotated_by" text;--> statement-breakpoint
ALTER TABLE "runner" ADD CONSTRAINT "runner_token_rotated_by_user_id_fk" FOREIGN KEY ("token_rotated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
-- 0074's journal timestamp is older than 0073's, so databases already at 0073 skipped it. Re-apply it idempotently.
ALTER TABLE "runner" ADD COLUMN IF NOT EXISTS "token_rotated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN IF NOT EXISTS "token_rotated_by" text;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runner_token_rotated_by_user_id_fk') THEN
		ALTER TABLE "runner" ADD CONSTRAINT "runner_token_rotated_by_user_id_fk" FOREIGN KEY ("token_rotated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
-- 0074's snapshot also missed 0073's column; carried here so the snapshot chain matches the schema again.
ALTER TABLE "workspace" ADD COLUMN IF NOT EXISTS "pr_project_context" boolean DEFAULT false NOT NULL;

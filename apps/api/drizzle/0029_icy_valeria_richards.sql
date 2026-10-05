ALTER TABLE "workspace_repo" ADD COLUMN "syncing_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD COLUMN "synced_by" text;--> statement-breakpoint
ALTER TABLE "workspace_repo" ADD CONSTRAINT "workspace_repo_synced_by_user_id_fk" FOREIGN KEY ("synced_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
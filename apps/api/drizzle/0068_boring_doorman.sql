ALTER TABLE "feedback_entry" ADD COLUMN "status_by_id" text;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD COLUMN "status_by_name" text;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD COLUMN "status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD COLUMN "status_project_id" text;--> statement-breakpoint
ALTER TABLE "feedback_entry" ADD CONSTRAINT "feedback_entry_status_by_id_user_id_fk" FOREIGN KEY ("status_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "container" ADD COLUMN "goal_position" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "goal_deferred_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "goal_blocked" text;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "review_cap" integer DEFAULT 8 NOT NULL;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "concurrency" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "board_doc_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "backfilled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "container" ADD CONSTRAINT "container_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
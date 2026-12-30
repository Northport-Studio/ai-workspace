ALTER TABLE "user" ADD COLUMN "email_digest_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "digest_category" text;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "digested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "external" jsonb;--> statement-breakpoint
CREATE INDEX "notification_digest_idx" ON "notification" USING btree ("user_id") WHERE "notification"."digest_category" is not null and "notification"."digested_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "item_project_external_unique" ON "item" USING btree ("project_id","external_key") WHERE "item"."external_key" is not null;
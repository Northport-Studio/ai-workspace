ALTER TABLE "notification" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "notification_subject_idx" ON "notification" USING btree ("subject") WHERE "notification"."settled_at" is null;
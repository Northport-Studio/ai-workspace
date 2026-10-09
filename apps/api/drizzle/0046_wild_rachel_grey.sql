ALTER TABLE "user" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
-- Everyone already here keeps their way in: the waitlist only holds back accounts made from now on.
UPDATE "user" SET "approved_at" = "created_at";

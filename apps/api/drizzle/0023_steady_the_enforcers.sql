ALTER TABLE "user" ADD COLUMN "email_two_factor" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "two_factor_preferred" text;
ALTER TABLE "user" ALTER COLUMN "email_two_factor" SET DEFAULT true;--> statement-breakpoint
-- Email codes are a backup for every existing account too, so a lost passkey or phone does not lock anyone out.
UPDATE "user" SET "email_two_factor" = true;

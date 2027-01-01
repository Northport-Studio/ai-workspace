ALTER TABLE "machine" ADD COLUMN "last_public_ip" text;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "files_changed" integer DEFAULT 0 NOT NULL;
ALTER TABLE "runner" ADD COLUMN "setup_token_hash" text;--> statement-breakpoint
ALTER TABLE "runner" ADD CONSTRAINT "runner_setup_token_hash_unique" UNIQUE("setup_token_hash");
ALTER TABLE "vault_grant" ADD COLUMN "loaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD COLUMN "error" text;
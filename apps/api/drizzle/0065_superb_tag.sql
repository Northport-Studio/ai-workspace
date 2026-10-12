ALTER TABLE "org_vault" DROP CONSTRAINT "org_vault_org";--> statement-breakpoint
ALTER TABLE "org_vault" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "org_vault_org" ON "org_vault" USING btree ("org_id") WHERE "org_vault"."retired_at" is null;
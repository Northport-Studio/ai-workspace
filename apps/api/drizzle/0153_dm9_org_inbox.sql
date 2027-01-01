ALTER TABLE "notification" ADD COLUMN "org_id" text;--> statement-breakpoint
-- Hand-edited (DM9): the new org_id columns are added nullable, filled from the row's workspace, then made NOT NULL.
ALTER TABLE "conversation" ADD COLUMN "org_id" text;--> statement-breakpoint
UPDATE "conversation" SET "org_id" = (SELECT "org_id" FROM "project" WHERE "project"."id" = "conversation"."workspace_id");--> statement-breakpoint
ALTER TABLE "conversation" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription" ADD COLUMN "org_id" text;--> statement-breakpoint
UPDATE "subscription" SET "org_id" = (SELECT "org_id" FROM "project" WHERE "project"."id" = "subscription"."workspace_id");--> statement-breakpoint
ALTER TABLE "subscription" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
UPDATE "notification" SET "org_id" = (SELECT "org_id" FROM "project" WHERE "project"."id" = "notification"."workspace_id") WHERE "workspace_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_org_idx" ON "conversation" USING btree ("org_id","kind");
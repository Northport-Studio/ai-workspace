ALTER TABLE "user" ADD COLUMN "is_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "user" SET "is_owner" = true WHERE "id" = (SELECT "id" FROM "user" WHERE "is_admin" ORDER BY "created_at" LIMIT 1);

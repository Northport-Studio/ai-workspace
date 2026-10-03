DELETE FROM "github_identity" a USING "github_identity" b
	WHERE a."github_id" = b."github_id" AND (a."updated_at" < b."updated_at" OR (a."updated_at" = b."updated_at" AND a."user_id" < b."user_id"));--> statement-breakpoint
ALTER TABLE "github_identity" ADD CONSTRAINT "github_identity_github_id_unique" UNIQUE("github_id");

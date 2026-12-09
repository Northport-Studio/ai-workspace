DROP TABLE "goal_change" CASCADE;--> statement-breakpoint
DROP TABLE "goal_iteration" CASCADE;--> statement-breakpoint
DROP TABLE "goal_stage" CASCADE;--> statement-breakpoint
ALTER TABLE "workspace" DROP COLUMN "canvas_pins_moved_at";--> statement-breakpoint
ALTER TABLE "container" DROP COLUMN "goal_stage_id";--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "phase";--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "design_round";--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "design_kept_at";--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "design_round_at";--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "backfilled_at";--> statement-breakpoint
-- Buckets once imported from S3_* at boot: S3_* no longer holds workspace files. Moves to or from one fail, its
-- workspaces are unpinned, and every unpinned workspace is pinned to its org's default bucket (as `defaultBucketRow`).
UPDATE "storage_migration" SET "state" = 'failed', "error" = 'The S3_* bucket no longer holds workspace files.', "finished_at" = now()
	WHERE "state" IN ('copying', 'catchup')
	AND ("from_bucket_id" IN (SELECT "id" FROM "storage_bucket" WHERE "source" = 'env') OR "to_bucket_id" IN (SELECT "id" FROM "storage_bucket" WHERE "source" = 'env'));--> statement-breakpoint
UPDATE "workspace" SET "storage_bucket_id" = NULL WHERE "storage_bucket_id" IN (SELECT "id" FROM "storage_bucket" WHERE "source" = 'env');--> statement-breakpoint
DELETE FROM "storage_bucket" WHERE "source" = 'env';--> statement-breakpoint
UPDATE "workspace" w SET "storage_bucket_id" = (
	SELECT b."id" FROM "storage_bucket" b
	WHERE b."accepts_new" AND ((b."scope" = 'org' AND b."org_id" = w."org_id") OR b."scope" = 'instance')
	ORDER BY (CASE WHEN b."scope" = 'org' THEN 0 ELSE 2 END) + (CASE WHEN b."is_default" THEN 0 ELSE 1 END), b."created_at", b."id"
	LIMIT 1
) WHERE w."storage_bucket_id" IS NULL;--> statement-breakpoint
-- Chats from before projects that had nothing said in them were closed, not converted: nothing reads them.
DELETE FROM "chat" c
	WHERE c."kind" = 'main' AND c."closed_at" IS NOT NULL
	AND c."container_id" IS NULL AND c."block_id" IS NULL AND c."sheet_id" IS NULL AND c."doc_id" IS NULL AND c."scope" IS NULL
	AND NOT EXISTS (SELECT 1 FROM "chat_message" m WHERE m."chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "chat_queue" q WHERE q."chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "chat" k WHERE k."parent_chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "action" a WHERE a."chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "action_version" v WHERE v."chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "goal" g WHERE g."chat_id" = c."id")
	AND NOT EXISTS (SELECT 1 FROM "canvas_sheet" s WHERE s."chat_id" = c."id");

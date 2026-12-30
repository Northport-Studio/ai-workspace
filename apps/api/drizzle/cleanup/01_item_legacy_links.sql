-- DM44 cleanup 1 of 5 (gated, never in the default migration run): the item's legacy links to `container` and `task`.
-- Dropping the columns drops their unique constraints and foreign keys with them. Run only through the gated job
-- (`lib/migrate/cleanup.ts`), after the soak gate is open and a release no longer reads `item.container_id`/`task_id`.
ALTER TABLE IF EXISTS "item" DROP COLUMN IF EXISTS "container_id";--> statement-breakpoint
ALTER TABLE IF EXISTS "item" DROP COLUMN IF EXISTS "task_id";

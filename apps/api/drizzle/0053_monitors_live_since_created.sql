-- A data move, written by hand in an empty migration (`drizzle-kit generate --custom`). 0052 added `live_at` with a
-- default of now(), which made every monitor that existed live as of the migration. They were live from the day
-- they were made: say so. No draft exists yet (a draft is a row written with `live_at` null by code that ships with
-- this migration), so every row is one that existed before.
UPDATE "flow" SET "live_at" = "created_at" WHERE "live_at" IS NOT NULL;--> statement-breakpoint
UPDATE "cron_monitor" SET "live_at" = "created_at" WHERE "live_at" IS NOT NULL;--> statement-breakpoint
UPDATE "monitor_environment" SET "live_at" = "created_at" WHERE "live_at" IS NOT NULL;

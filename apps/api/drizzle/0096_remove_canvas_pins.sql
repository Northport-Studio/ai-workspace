-- Canvas context pins go (lib/pins-migration.ts moves each workspace's into its people's sidebar Pinned lists, then
-- sets this). A message with nothing selected reads nothing but itself where it read the pinned blocks.
ALTER TABLE "workspace" ADD COLUMN "canvas_pins_moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_queue" DROP COLUMN "excluded_pins";--> statement-breakpoint
UPDATE "user_preference" SET "prefs" = jsonb_set("prefs", '{context,workspace}', '"selected"') WHERE "prefs"->'context'->>'workspace' = 'pinned';--> statement-breakpoint
UPDATE "user_preference" SET "prefs" = jsonb_set("prefs", '{context,project}', '"selected"') WHERE "prefs"->'context'->>'project' = 'pinned';

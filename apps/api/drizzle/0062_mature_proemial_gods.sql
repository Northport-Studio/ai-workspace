CREATE TABLE "canvas_board_member" (
	"board_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canvas_board_member_board_id_user_id_pk" PRIMARY KEY("board_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "canvas_board" ADD COLUMN "access" text DEFAULT 'workspace' NOT NULL;--> statement-breakpoint
ALTER TABLE "canvas_board_member" ADD CONSTRAINT "canvas_board_member_board_id_canvas_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."canvas_board"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_board_member" ADD CONSTRAINT "canvas_board_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Access moves from the tab to its board, and nobody may see more than before.
-- A restricted tab's creator counted as an editor of it without a row: written down, so the lists below are whole.
INSERT INTO "canvas_sheet_member" ("sheet_id", "user_id", "role")
SELECT "id", "created_by", 'editor' FROM "canvas_sheet" WHERE "access" = 'restricted' AND "created_by" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- A board all of whose tabs were restricted is restricted itself, for the people who were on every one of its tabs.
UPDATE "canvas_board" b SET "access" = 'restricted'
WHERE NOT b."first"
	AND EXISTS (SELECT 1 FROM "canvas_sheet" s WHERE s."board_id" = b."id")
	AND NOT EXISTS (SELECT 1 FROM "canvas_sheet" s WHERE s."board_id" = b."id" AND s."access" <> 'restricted');--> statement-breakpoint
INSERT INTO "canvas_board_member" ("board_id", "user_id", "role")
SELECT s."board_id", m."user_id", CASE WHEN bool_or(m."role" = 'viewer') THEN 'viewer' ELSE 'editor' END
FROM "canvas_sheet" s
JOIN "canvas_board" b ON b."id" = s."board_id" AND b."access" = 'restricted'
JOIN "canvas_sheet_member" m ON m."sheet_id" = s."id"
GROUP BY s."board_id", m."user_id"
HAVING count(*) = (SELECT count(*) FROM "canvas_sheet" s2 WHERE s2."board_id" = s."board_id");--> statement-breakpoint
-- Every other restricted tab (beside open tabs, or on the first board, which stays open) moves to a restricted board of its own, named after it, with its list.
INSERT INTO "canvas_board" ("id", "workspace_id", "name", "position", "first", "access", "created_by")
SELECT 'brd_' || substr(md5('tab:' || s."id"), 1, 26), s."workspace_id", s."name",
	(SELECT coalesce(max(x."position"), 0) FROM "canvas_board" x WHERE x."workspace_id" = s."workspace_id") + row_number() OVER (PARTITION BY s."workspace_id" ORDER BY s."position", s."created_at"),
	false, 'restricted', s."created_by"
FROM "canvas_sheet" s
LEFT JOIN "canvas_board" b ON b."id" = s."board_id"
WHERE s."access" = 'restricted' AND (b."id" IS NULL OR b."access" <> 'restricted');--> statement-breakpoint
INSERT INTO "canvas_board_member" ("board_id", "user_id", "role")
SELECT 'brd_' || substr(md5('tab:' || s."id"), 1, 26), m."user_id", m."role"
FROM "canvas_sheet" s
LEFT JOIN "canvas_board" b ON b."id" = s."board_id"
JOIN "canvas_sheet_member" m ON m."sheet_id" = s."id"
WHERE s."access" = 'restricted' AND (b."id" IS NULL OR b."access" <> 'restricted');--> statement-breakpoint
UPDATE "canvas_sheet" s SET "board_id" = 'brd_' || substr(md5('tab:' || s."id"), 1, 26)
WHERE s."access" = 'restricted'
	AND NOT EXISTS (SELECT 1 FROM "canvas_board" b WHERE b."id" = s."board_id" AND b."access" = 'restricted');--> statement-breakpoint
DROP TABLE "canvas_sheet_member" CASCADE;--> statement-breakpoint
ALTER TABLE "canvas_sheet" DROP COLUMN "access";

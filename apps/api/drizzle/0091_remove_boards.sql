-- Boards go: the workspace holds its docs, prototypes and canvases itself (docs/public/features/canvas.md).
-- Restricted boards were opened in 0082, their restriction carried to their tabs. Carried again here for any board
-- restricted since, so no tab opens up when its board goes.
UPDATE "canvas_sheet" SET "access" = 'restricted' WHERE "board_id" IN (SELECT "id" FROM "canvas_board" WHERE "access" = 'restricted');
--> statement-breakpoint
INSERT INTO "canvas_sheet_member" ("sheet_id", "user_id", "role")
SELECT s."id", m."user_id", m."role" FROM "canvas_sheet" s JOIN "canvas_board_member" m ON m."board_id" = s."board_id" WHERE s."access" = 'restricted'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "canvas_sheet_member" ("sheet_id", "user_id", "role")
SELECT s."id", s."created_by", 'editor' FROM "canvas_sheet" s WHERE s."access" = 'restricted' AND s."created_by" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- The tab that held each other board's docs (its first) stays a `tab`: a document of docs, merged into the workspace's
-- own by the API once its runner is online (lib/docs-merge.ts), or kept apart while it is restricted.
CREATE TEMP TABLE "board_docs_tab" AS
SELECT DISTINCT ON (s."board_id") s."board_id", s."id" AS "sheet_id"
FROM "canvas_sheet" s JOIN "canvas_board" b ON b."id" = s."board_id"
WHERE NOT b."first" AND s."kind" = 'tab'
ORDER BY s."board_id", s."position", s."created_at";
--> statement-breakpoint
-- Every other tab is a canvas: its blocks stay where they are.
UPDATE "canvas_sheet" SET "kind" = 'canvas' WHERE "kind" = 'tab' AND "id" NOT IN (SELECT "sheet_id" FROM "board_docs_tab");
--> statement-breakpoint
-- A chat of another board's docs goes with their document, so a restricted one's chats stay as restricted.
UPDATE "chat" c SET "sheet_id" = t."sheet_id", "scope" = 'doc'
FROM "board_docs_tab" t
WHERE c."board_id" = t."board_id" AND c."sheet_id" IS NULL AND c."block_id" IS NULL AND c."container_id" IS NULL AND c."scope" IS NULL;
--> statement-breakpoint
DROP TABLE "board_docs_tab";
--> statement-breakpoint
ALTER TABLE "canvas_sheet" DROP CONSTRAINT "canvas_sheet_board_id_canvas_board_id_fk";
--> statement-breakpoint
ALTER TABLE "canvas_board" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "canvas_board_member" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "canvas_board_member" CASCADE;--> statement-breakpoint
DROP TABLE "canvas_board" CASCADE;--> statement-breakpoint
DROP INDEX "chat_doc_idx";--> statement-breakpoint
ALTER TABLE "canvas_sheet" ALTER COLUMN "kind" SET DEFAULT 'canvas';--> statement-breakpoint
CREATE INDEX "chat_doc_idx" ON "chat" USING btree ("workspace_id","doc_id");--> statement-breakpoint
ALTER TABLE "canvas_sheet" DROP COLUMN "board_id";--> statement-breakpoint
ALTER TABLE "chat" DROP COLUMN "board_id";
--> statement-breakpoint
ALTER TABLE "goal" DROP COLUMN "board_id";
CREATE TABLE "canvas_sheet_member" (
	"sheet_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canvas_sheet_member_sheet_id_user_id_pk" PRIMARY KEY("sheet_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "access" text DEFAULT 'workspace' NOT NULL;--> statement-breakpoint
ALTER TABLE "canvas_sheet_member" ADD CONSTRAINT "canvas_sheet_member_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_sheet_member" ADD CONSTRAINT "canvas_sheet_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Board restrictions move onto the items the board held: each tab keeps the people who could open it.
UPDATE "canvas_sheet" SET "access" = 'restricted' WHERE "board_id" IN (SELECT "id" FROM "canvas_board" WHERE "access" = 'restricted');
--> statement-breakpoint
INSERT INTO "canvas_sheet_member" ("sheet_id", "user_id", "role")
SELECT s."id", m."user_id", m."role" FROM "canvas_sheet" s JOIN "canvas_board_member" m ON m."board_id" = s."board_id" WHERE s."access" = 'restricted'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- A restricted sheet keeps the person who made it, so it is never left with an empty list and an owner-only door.
INSERT INTO "canvas_sheet_member" ("sheet_id", "user_id", "role")
SELECT s."id", s."created_by", 'editor' FROM "canvas_sheet" s WHERE s."access" = 'restricted' AND s."created_by" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "canvas_board" SET "access" = 'workspace' WHERE "access" = 'restricted';

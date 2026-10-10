CREATE TABLE "canvas_board" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"first" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "board_id" text;--> statement-breakpoint
ALTER TABLE "canvas_board" ADD CONSTRAINT "canvas_board_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_board" ADD CONSTRAINT "canvas_board_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canvas_board_workspace_idx" ON "canvas_board" USING btree ("workspace_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "canvas_board_first_idx" ON "canvas_board" USING btree ("workspace_id") WHERE "canvas_board"."first";--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD CONSTRAINT "canvas_sheet_board_id_canvas_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."canvas_board"("id") ON DELETE set null ON UPDATE no action;
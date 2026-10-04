CREATE TABLE "canvas_sheet" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"access" text DEFAULT 'workspace' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "canvas_sheet_member" (
	"sheet_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canvas_sheet_member_sheet_id_user_id_pk" PRIMARY KEY("sheet_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "sheet_id" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD CONSTRAINT "canvas_sheet_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD CONSTRAINT "canvas_sheet_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_sheet_member" ADD CONSTRAINT "canvas_sheet_member_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_sheet_member" ADD CONSTRAINT "canvas_sheet_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canvas_sheet_workspace_idx" ON "canvas_sheet" USING btree ("workspace_id","position");
CREATE TABLE "container_attachment" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"path" text NOT NULL,
	"name" text NOT NULL,
	"size" bigint DEFAULT 0 NOT NULL,
	"attached_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "container_attachment_path" UNIQUE("container_id","path")
);
--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "kind" text DEFAULT 'tab' NOT NULL;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "question" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "chat_id" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "canvas_sheet" ADD COLUMN "blocks_posted" integer;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "context_blocks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "excluded_pins" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD CONSTRAINT "container_attachment_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "container_attachment" ADD CONSTRAINT "container_attachment_attached_by_user_id_fk" FOREIGN KEY ("attached_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
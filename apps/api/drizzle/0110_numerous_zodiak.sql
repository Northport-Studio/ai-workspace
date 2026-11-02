CREATE TABLE "doc_edit" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"doc_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"before" text NOT NULL,
	"after" text NOT NULL,
	"state" text DEFAULT 'proposed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "doc_edit" ADD CONSTRAINT "doc_edit_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_edit" ADD CONSTRAINT "doc_edit_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "doc_edit_workspace_idx" ON "doc_edit" USING btree ("workspace_id","doc_id");--> statement-breakpoint
CREATE INDEX "doc_edit_chat_idx" ON "doc_edit" USING btree ("chat_id");
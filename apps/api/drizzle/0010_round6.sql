CREATE TABLE "file_conflict" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container" text,
	"path" text NOT NULL,
	"title" text,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"block_id" text,
	"ours" jsonb NOT NULL,
	"theirs" jsonb NOT NULL,
	"has_base" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolution" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat" DROP CONSTRAINT "chat_scope";--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "forked_from_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "forked_seq" integer;--> statement-breakpoint
ALTER TABLE "file_conflict" ADD CONSTRAINT "file_conflict_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "file_conflict_workspace_idx" ON "file_conflict" USING btree ("workspace_id","status");--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_forked_from_id_chat_id_fk" FOREIGN KEY ("forked_from_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_scope_idx" ON "chat" USING btree ("workspace_id","container_id","user_id");
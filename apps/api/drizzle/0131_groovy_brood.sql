CREATE TABLE "entity_link" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"from_key" text NOT NULL,
	"from_kind" text NOT NULL,
	"to_key" text NOT NULL,
	"to_kind" text NOT NULL,
	"relation" text NOT NULL,
	"origin_key" text NOT NULL,
	"quote" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entity_link" ADD CONSTRAINT "entity_link_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_link" ADD CONSTRAINT "entity_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_link_unique" ON "entity_link" USING btree ("workspace_id","from_key","to_key","relation","origin_key");--> statement-breakpoint
CREATE INDEX "entity_link_to_idx" ON "entity_link" USING btree ("workspace_id","to_key");--> statement-breakpoint
CREATE INDEX "entity_link_origin_idx" ON "entity_link" USING btree ("workspace_id","origin_key");
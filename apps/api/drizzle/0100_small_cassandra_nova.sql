CREATE TABLE "doc_share" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"sheet_id" text,
	"doc_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "doc_share_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "allow_public_doc_links" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_share" ADD CONSTRAINT "doc_share_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_share" ADD CONSTRAINT "doc_share_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_share" ADD CONSTRAINT "doc_share_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_share" ADD CONSTRAINT "doc_share_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "doc_share_live_idx" ON "doc_share" USING btree ("workspace_id","doc_id") WHERE "doc_share"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "doc_share_org_idx" ON "doc_share" USING btree ("org_id");
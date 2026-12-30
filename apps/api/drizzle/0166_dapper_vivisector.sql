CREATE TABLE "canvas_meta" (
	"workspace_id" text NOT NULL,
	"bundle" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"blocks" integer DEFAULT 0 NOT NULL,
	"state_bytes" integer DEFAULT 0 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canvas_meta_workspace_id_bundle_pk" PRIMARY KEY("workspace_id","bundle")
);
--> statement-breakpoint
CREATE TABLE "doc_meta" (
	"workspace_id" text NOT NULL,
	"doc_id" text NOT NULL,
	"sheet_id" text,
	"title" text DEFAULT '' NOT NULL,
	"bundle" text,
	"state_bytes" integer DEFAULT 0 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doc_meta_workspace_id_doc_id_pk" PRIMARY KEY("workspace_id","doc_id")
);
--> statement-breakpoint
ALTER TABLE "canvas_meta" ADD CONSTRAINT "canvas_meta_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvas_meta" ADD CONSTRAINT "canvas_meta_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_meta" ADD CONSTRAINT "doc_meta_workspace_id_project_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_meta" ADD CONSTRAINT "doc_meta_sheet_id_canvas_sheet_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."canvas_sheet"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_meta" ADD CONSTRAINT "doc_meta_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "doc_meta_sheet_idx" ON "doc_meta" USING btree ("sheet_id");
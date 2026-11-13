CREATE TABLE "page" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"container_id" text NOT NULL,
	"path" text NOT NULL,
	"title" text,
	"visibility" text DEFAULT 'project' NOT NULL,
	"pinned_sha" text,
	"shared_by" text,
	"shared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_member" (
	"page_id" text NOT NULL,
	"user_id" text NOT NULL,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_member_page_id_user_id_pk" PRIMARY KEY("page_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "agent_pages" text DEFAULT 'project' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "claude_ai_tools_off" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_shared_by_user_id_fk" FOREIGN KEY ("shared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_member" ADD CONSTRAINT "page_member_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_member" ADD CONSTRAINT "page_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_member" ADD CONSTRAINT "page_member_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "page_container_path_idx" ON "page" USING btree ("container_id","path");--> statement-breakpoint
CREATE INDEX "page_workspace_idx" ON "page" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "page_member_user_idx" ON "page_member" USING btree ("user_id");
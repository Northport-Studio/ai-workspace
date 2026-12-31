CREATE TABLE "research" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"home_project_id" text NOT NULL,
	"made_in_project_id" text,
	"doc_id" text NOT NULL,
	"object_id" text,
	"title" text NOT NULL,
	"summary" text,
	"layer" text NOT NULL,
	"category" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"scope" text DEFAULT 'project' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"confidence" text,
	"last_checked_at" timestamp with time zone,
	"refresh_days" integer,
	"reviewer_id" text,
	"agents_can_cite" boolean DEFAULT true NOT NULL,
	"made_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_example" (
	"id" text PRIMARY KEY NOT NULL,
	"research_id" text NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"object_id" text,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"path" text NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"made_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_share" (
	"research_id" text NOT NULL,
	"project_id" text NOT NULL,
	"org_id" text NOT NULL,
	"version_mode" text DEFAULT 'latest' NOT NULL,
	"pinned_version" integer,
	"can_edit" boolean DEFAULT false NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_share_research_id_project_id_pk" PRIMARY KEY("research_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "research_source" (
	"research_id" text NOT NULL,
	"n" integer NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"kind" text NOT NULL,
	"accessed_at" timestamp with time zone,
	CONSTRAINT "research_source_research_id_n_pk" PRIMARY KEY("research_id","n")
);
--> statement-breakpoint
CREATE TABLE "research_use" (
	"id" text PRIMARY KEY NOT NULL,
	"research_id" text NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"run_id" text,
	"object_id" text,
	"version" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "research" ADD CONSTRAINT "research_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research" ADD CONSTRAINT "research_home_project_id_project_id_fk" FOREIGN KEY ("home_project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research" ADD CONSTRAINT "research_made_in_project_id_project_id_fk" FOREIGN KEY ("made_in_project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research" ADD CONSTRAINT "research_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research" ADD CONSTRAINT "research_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_example" ADD CONSTRAINT "research_example_research_id_research_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_example" ADD CONSTRAINT "research_example_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_example" ADD CONSTRAINT "research_example_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_example" ADD CONSTRAINT "research_example_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_share" ADD CONSTRAINT "research_share_research_id_research_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_share" ADD CONSTRAINT "research_share_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_share" ADD CONSTRAINT "research_share_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_source" ADD CONSTRAINT "research_source_research_id_research_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_source" ADD CONSTRAINT "research_source_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_use" ADD CONSTRAINT "research_use_research_id_research_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_use" ADD CONSTRAINT "research_use_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_use" ADD CONSTRAINT "research_use_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_use" ADD CONSTRAINT "research_use_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "research_org_idx" ON "research" USING btree ("org_id","scope");--> statement-breakpoint
CREATE INDEX "research_home_idx" ON "research" USING btree ("home_project_id");--> statement-breakpoint
CREATE INDEX "research_doc_idx" ON "research" USING btree ("home_project_id","doc_id");--> statement-breakpoint
CREATE INDEX "research_example_research_idx" ON "research_example" USING btree ("research_id");--> statement-breakpoint
CREATE INDEX "research_share_project_idx" ON "research_share" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "research_use_research_idx" ON "research_use" USING btree ("research_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "research_use_project_idx" ON "research_use" USING btree ("project_id");
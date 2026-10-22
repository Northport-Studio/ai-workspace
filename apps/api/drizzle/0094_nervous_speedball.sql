CREATE TABLE "published_port" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"port" integer NOT NULL,
	"runner_id" text NOT NULL,
	"label" text NOT NULL,
	"domain" text NOT NULL,
	"edge" boolean DEFAULT false NOT NULL,
	"host" text NOT NULL,
	"visibility" text DEFAULT 'team' NOT NULL,
	"until" text DEFAULT 'process' NOT NULL,
	"pid" integer,
	"command" text,
	"published_by" text,
	"published_at" timestamp with time zone,
	"unpublished_at" timestamp with time zone,
	"unpublished_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "published_port_host_unique" UNIQUE("host")
);
--> statement-breakpoint
ALTER TABLE "public_host" ALTER COLUMN "repo_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "public_host" ALTER COLUMN "app_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "public_host" ALTER COLUMN "port" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "public_host" ADD COLUMN "published_port_id" text;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_port" ADD CONSTRAINT "published_port_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "published_port_container_port_uniq" ON "published_port" USING btree ("container_id","port");--> statement-breakpoint
CREATE INDEX "published_port_runner_idx" ON "published_port" USING btree ("runner_id");--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_published_port_id_published_port_id_fk" FOREIGN KEY ("published_port_id") REFERENCES "public"."published_port"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "public_host_published_port_uniq" ON "public_host" USING btree ("published_port_id");--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_owner" CHECK (("public_host"."published_port_id" is null) = ("public_host"."repo_id" is not null and "public_host"."app_name" is not null and "public_host"."port" is not null));
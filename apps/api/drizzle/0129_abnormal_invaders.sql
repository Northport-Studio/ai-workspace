CREATE TABLE "workspace_runner" (
	"workspace_id" text NOT NULL,
	"runner_id" text NOT NULL,
	"container_id" text,
	"added_by" text,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_runner_workspace_id_runner_id_pk" PRIMARY KEY("workspace_id","runner_id")
);
--> statement-breakpoint
ALTER TABLE "runner_connect" ADD COLUMN "key_id" text;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_runner" ADD CONSTRAINT "workspace_runner_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_runner_runner_idx" ON "workspace_runner" USING btree ("runner_id");--> statement-breakpoint
INSERT INTO "workspace_runner" ("workspace_id", "runner_id", "container_id", "added_by", "source")
SELECT DISTINCT ON (c."workspace_id", c."remote_runner_id") c."workspace_id", c."remote_runner_id", c."id", NULL, 'chat'
FROM "container" c
WHERE c."remote_runner_id" IS NOT NULL
ORDER BY c."workspace_id", c."remote_runner_id", c."created_at" DESC
ON CONFLICT DO NOTHING;

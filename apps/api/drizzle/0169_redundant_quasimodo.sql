CREATE TABLE "app_deploy" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"kind" text DEFAULT 'deploy' NOT NULL,
	"runner_id" text,
	"status" text DEFAULT 'running' NOT NULL,
	"source_sha" text,
	"error" text,
	"started_by" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "source_sha" text;--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "last_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_deploy" ADD CONSTRAINT "app_deploy_app_id_app_object_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_deploy" ADD CONSTRAINT "app_deploy_runner_id_machine_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_deploy" ADD CONSTRAINT "app_deploy_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_deploy_app_idx" ON "app_deploy" USING btree ("app_id","started_at");
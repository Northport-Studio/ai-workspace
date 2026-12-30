CREATE TABLE "app" (
	"object_id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"subdomain" text NOT NULL,
	"access" text DEFAULT 'link' NOT NULL,
	"password_hash" text,
	"persistence" text DEFAULT 'keep' NOT NULL,
	"seed_path" text,
	"stop_after_days" integer,
	"runs_on" text,
	"build_run_id" text,
	"status" text DEFAULT 'stopped' NOT NULL,
	"legacy_app_config_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_uptime_bucket" (
	"app_id" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"up_seconds" integer DEFAULT 0 NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "app_uptime_bucket_app_id_hour_pk" PRIMARY KEY("app_id","hour")
);
--> statement-breakpoint
CREATE TABLE "photo" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"project_id" text NOT NULL,
	"path" text NOT NULL,
	"sha256" text NOT NULL,
	"kind" text DEFAULT 'photo' NOT NULL,
	"taken_at" timestamp with time zone,
	"exif" jsonb,
	"width" integer,
	"height" integer,
	"duration_ms" integer,
	"shot_by" text,
	"caption" text,
	"favourite_by" text[] DEFAULT '{}'::text[] NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photo_album" (
	"object_id" text PRIMARY KEY NOT NULL,
	"cover_photo_id" text,
	"smart_query" jsonb,
	"shared_group_id" text,
	"shared_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_runs_on_machine_id_fk" FOREIGN KEY ("runs_on") REFERENCES "public"."machine"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_legacy_app_config_id_app_config_id_fk" FOREIGN KEY ("legacy_app_config_id") REFERENCES "public"."app_config"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_uptime_bucket" ADD CONSTRAINT "app_uptime_bucket_app_id_app_object_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_album" ADD CONSTRAINT "photo_album_object_id_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."object"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_album" ADD CONSTRAINT "photo_album_cover_photo_id_photo_id_fk" FOREIGN KEY ("cover_photo_id") REFERENCES "public"."photo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_album" ADD CONSTRAINT "photo_album_shared_by_user_id_fk" FOREIGN KEY ("shared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_subdomain_uniq" ON "app" USING btree ("subdomain");--> statement-breakpoint
CREATE UNIQUE INDEX "app_legacy_config_uniq" ON "app" USING btree ("legacy_app_config_id");--> statement-breakpoint
CREATE INDEX "app_project_idx" ON "app" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "photo_project_path" ON "photo" USING btree ("project_id","path");--> statement-breakpoint
CREATE INDEX "photo_project_taken_idx" ON "photo" USING btree ("project_id","taken_at" DESC NULLS LAST);
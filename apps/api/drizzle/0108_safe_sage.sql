ALTER TABLE "container_repo" ADD COLUMN "id" text DEFAULT 'crp_' || replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "dir" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "deploy_order" integer;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "follows_id" text;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "follows_sha" text;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "part" integer;--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "auto_rebase" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "container_repo" DROP CONSTRAINT "container_repo_container_id_repo_id_pk";--> statement-breakpoint
ALTER TABLE "container_repo" ADD CONSTRAINT "container_repo_container_id_repo_id_dir_pk" PRIMARY KEY("container_id","repo_id","dir");--> statement-breakpoint
ALTER TABLE "container_repo" ADD CONSTRAINT "container_repo_id" UNIQUE("id");
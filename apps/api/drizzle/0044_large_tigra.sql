ALTER TABLE "org" ADD COLUMN "agent_feedback" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "use_docker" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "shm_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "limit_cpus" real;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "limit_memory_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "shm_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "resources_warned" text;
ALTER TABLE "workspace" ADD COLUMN "shm_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "limit_cpus" real;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "limit_memory_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "shm_mb" integer;--> statement-breakpoint
ALTER TABLE "container" ADD COLUMN "resources_warned" text;
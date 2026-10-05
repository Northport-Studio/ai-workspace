CREATE TABLE "agent_usage_limit" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"resets_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "cpu_threshold" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "memory_threshold" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "load_hysteresis" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "max_queue_wait_minutes" integer;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "auto_pause_idle_boxes" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "busy_idle_minutes" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_queue" ADD COLUMN "held_by" text;--> statement-breakpoint
ALTER TABLE "agent_usage_limit" ADD CONSTRAINT "agent_usage_limit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_queue_held_idx" ON "chat_queue" USING btree ("held_by");
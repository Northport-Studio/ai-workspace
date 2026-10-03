CREATE TABLE "runner_device_change" (
	"id" text PRIMARY KEY NOT NULL,
	"runner_id" text NOT NULL,
	"public_key" text NOT NULL,
	"machine_id_hash" text NOT NULL,
	"hostname" text NOT NULL,
	"os" text NOT NULL,
	"arch" text NOT NULL,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"decision" text,
	"decided_at" timestamp with time zone,
	"decided_by" text
);
--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "device_public_key" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "device_machine_id_hash" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "device_hostname" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "device_os" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "device_pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runner_device_change" ADD CONSTRAINT "runner_device_change_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_device_change" ADD CONSTRAINT "runner_device_change_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runner_device_change_runner_idx" ON "runner_device_change" USING btree ("runner_id");
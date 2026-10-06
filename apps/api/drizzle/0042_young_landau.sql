CREATE TABLE "container_check" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"command" text NOT NULL,
	"exit_code" integer NOT NULL,
	"ok" boolean NOT NULL,
	"duration_ms" integer NOT NULL,
	"output_tail" text DEFAULT '' NOT NULL,
	"commits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "container_criterion" (
	"id" text PRIMARY KEY NOT NULL,
	"container_id" text NOT NULL,
	"text" text NOT NULL,
	"ticked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ticked_by" text NOT NULL,
	"note" text,
	"commits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "container_repo" ADD COLUMN "pr_draft" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "container_check" ADD CONSTRAINT "container_check_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "container_criterion" ADD CONSTRAINT "container_criterion_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "container_check_container_idx" ON "container_check" USING btree ("container_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "container_criterion_text_idx" ON "container_criterion" USING btree ("container_id","text");
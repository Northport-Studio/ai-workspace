CREATE TABLE "direct_ticket" (
	"id" text PRIMARY KEY NOT NULL,
	"runner_id" text NOT NULL,
	"user_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"purpose" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "direct_url" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "direct_status" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "direct_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "direct_error" text;--> statement-breakpoint
ALTER TABLE "direct_ticket" ADD CONSTRAINT "direct_ticket_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_ticket" ADD CONSTRAINT "direct_ticket_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "direct_ticket_expires_idx" ON "direct_ticket" USING btree ("expires_at");
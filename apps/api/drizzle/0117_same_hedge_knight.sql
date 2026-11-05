CREATE TABLE "runner_promotion" (
	"id" text PRIMARY KEY NOT NULL,
	"runner_id" text NOT NULL,
	"requested_by" text NOT NULL,
	"from_scope" text NOT NULL,
	"from_org_id" text,
	"from_owner_id" text,
	"tier" text DEFAULT 'standard' NOT NULL,
	"hosting" text DEFAULT 'keep' NOT NULL,
	"release_domains" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"decision" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_from_org_id_org_id_fk" FOREIGN KEY ("from_org_id") REFERENCES "public"."org"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_from_owner_id_user_id_fk" FOREIGN KEY ("from_owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_promotion" ADD CONSTRAINT "runner_promotion_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runner_promotion_runner_idx" ON "runner_promotion" USING btree ("runner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "runner_promotion_open_uniq" ON "runner_promotion" USING btree ("runner_id") WHERE "runner_promotion"."decision" is null;
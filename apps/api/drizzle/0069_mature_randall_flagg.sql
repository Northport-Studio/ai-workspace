CREATE TABLE "plan" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"public" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"stripe_product_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_version" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"version" integer NOT NULL,
	"monthly_cents" integer NOT NULL,
	"yearly_cents" integer NOT NULL,
	"currency" text DEFAULT 'eur' NOT NULL,
	"limits" jsonb NOT NULL,
	"stripe_price_month" text,
	"stripe_price_year" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "plan_version_id" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "limits" jsonb;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "grandfathered" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "pending_plan_version_id" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "pending_plan_interval" text;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "pending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "stripe_schedule_id" text;--> statement-breakpoint
ALTER TABLE "plan_version" ADD CONSTRAINT "plan_version_plan_id_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_version" ADD CONSTRAINT "plan_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_one_default_idx" ON "plan" USING btree ("is_default") WHERE "plan"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "plan_version_plan_version_idx" ON "plan_version" USING btree ("plan_id","version");--> statement-breakpoint
CREATE INDEX "plan_version_month_idx" ON "plan_version" USING btree ("stripe_price_month");--> statement-breakpoint
CREATE INDEX "plan_version_year_idx" ON "plan_version" USING btree ("stripe_price_year");--> statement-breakpoint
ALTER TABLE "org" ADD CONSTRAINT "org_plan_version_id_plan_version_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_version"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org" ADD CONSTRAINT "org_pending_plan_version_id_plan_version_id_fk" FOREIGN KEY ("pending_plan_version_id") REFERENCES "public"."plan_version"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The plans that were hard-coded in packages/shared/src/plans.ts, as version 1 (prices in euro cents). Their Stripe
-- price ids come from the STRIPE_PRICE_* variables once, when the API starts (lib/plans.ts, importLegacyStripePrices).
INSERT INTO "plan" ("id", "name", "summary", "sort_order", "public", "is_default") VALUES
	('free', 'Solo', 'One person. Every feature, on your own hardware.', 0, true, true),
	('team2', 'Team 2', 'Up to 2 people working together in shared workspaces.', 1, true, false),
	('team5', 'Team 5', 'Up to 5 people.', 2, true, false),
	('team10', 'Team 10', 'Up to 10 people.', 3, true, false),
	('business', 'Business', '11 people and more, with no upper limit.', 4, true, false)
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "plan_version" ("id", "plan_id", "version", "monthly_cents", "yearly_cents", "limits") VALUES
	('plv_free_1', 'free', 1, 0, 0, '{"editorSeats":1,"viewers":false}'),
	('plv_team2_1', 'team2', 1, 999, 9990, '{"editorSeats":2,"viewers":true}'),
	('plv_team5_1', 'team5', 1, 1999, 19990, '{"editorSeats":5,"viewers":true}'),
	('plv_team10_1', 'team10', 1, 2999, 29990, '{"editorSeats":10,"viewers":true}'),
	('plv_business_1', 'business', 1, 4999, 49990, '{"editorSeats":null,"viewers":true}')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
-- Every org on the version of the plan it has; an ended subscription (or an unknown plan) is on Solo.
UPDATE "org" SET "plan" = 'free' WHERE "billing_status" = 'ended' OR "plan" NOT IN ('free', 'team2', 'team5', 'team10', 'business');--> statement-breakpoint
UPDATE "org" SET "plan_version_id" = "plan_version"."id", "limits" = "plan_version"."limits" FROM "plan_version" WHERE "plan_version"."plan_id" = "org"."plan" AND "plan_version"."version" = 1;

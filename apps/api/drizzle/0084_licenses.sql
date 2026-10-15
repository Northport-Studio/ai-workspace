CREATE TABLE "license" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"paid_by_org_id" text,
	"plan_version_id" text,
	"interval" text,
	"status" text DEFAULT 'active' NOT NULL,
	"stripe_customer_id" text,
	"stripe_subscription_id" text,
	"renews_at" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "license_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
ALTER TABLE "plan_version" ALTER COLUMN "currency" SET DEFAULT 'usd';--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "license_seats" integer;--> statement-breakpoint
ALTER TABLE "license" ADD CONSTRAINT "license_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license" ADD CONSTRAINT "license_paid_by_org_id_org_id_fk" FOREIGN KEY ("paid_by_org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license" ADD CONSTRAINT "license_plan_version_id_plan_version_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_version"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license" ADD CONSTRAINT "license_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "license_user_idx" ON "license" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "license_org_idx" ON "license" USING btree ("paid_by_org_id");--> statement-breakpoint
-- Per-user licenses replace the organization seat plans. Every existing version and every org's snapshot is read as
-- the new limits; Free stays the default plan, the License and Enterprise plans are seeded (prices in US cents, per
-- seat; their Stripe price ids are pasted in Admin → Plans), and the team plans are archived: orgs on them keep
-- them until their subscription ends.
UPDATE "plan_version" SET "limits" = '{"minSeats":1,"coversOrg":false}';--> statement-breakpoint
UPDATE "org" SET "limits" = NULL;--> statement-breakpoint
UPDATE "plan_version" SET "currency" = 'usd' WHERE "monthly_cents" = 0 AND "yearly_cents" = 0;--> statement-breakpoint
UPDATE "plan" SET "name" = 'Free', "summary" = 'Read anything you are invited to, edit what you create.', "sort_order" = 0, "updated_at" = now() WHERE "id" = 'free';--> statement-breakpoint
UPDATE "plan" SET "public" = false, "archived_at" = now(), "sort_order" = 100 + "sort_order", "updated_at" = now() WHERE "id" IN ('team2', 'team5', 'team10', 'business');--> statement-breakpoint
INSERT INTO "plan" ("id", "name", "summary", "sort_order", "public", "is_default") VALUES
	('license', 'License', 'Your own license: edit in any organization you are in, and use hosted domains.', 1, true, false),
	('enterprise', 'Enterprise', 'A license for every member of your organization, at a lower price per seat.', 2, true, false)
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "plan_version" ("id", "plan_id", "version", "monthly_cents", "yearly_cents", "currency", "limits") VALUES
	('plv_license_1', 'license', 1, 1999, 19990, 'usd', '{"minSeats":1,"coversOrg":false}'),
	('plv_enterprise_1', 'enterprise', 1, 1499, 14990, 'usd', '{"minSeats":10,"coversOrg":true}')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
-- Orgs that pay for a seat plan today: each person who can edit there holds a license, paid by the org, until the
-- subscription renews (what they paid for is honoured; after that the org buys licenses or Enterprise).
INSERT INTO "license" ("id", "user_id", "paid_by_org_id", "plan_version_id", "interval", "status", "renews_at", "expires_at")
SELECT 'lic_carried_' || o."id" || '_' || m."user_id", m."user_id", o."id", 'plv_license_1', o."plan_interval", 'active', o."plan_renews_at", COALESCE(o."plan_renews_at", now() + interval '30 days')
FROM "org" o INNER JOIN "org_member" m ON m."org_id" = o."id"
WHERE o."billing_status" IN ('active', 'past_due') AND o."plan" IN ('team2', 'team5', 'team10', 'business') AND m."role" IN ('owner', 'admin', 'member')
ON CONFLICT ("id") DO NOTHING;

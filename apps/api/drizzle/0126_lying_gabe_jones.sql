ALTER TABLE "org" DROP CONSTRAINT IF EXISTS "org_stripe_customer_id_unique";--> statement-breakpoint
ALTER TABLE "org" DROP CONSTRAINT IF EXISTS "org_plan_version_id_plan_version_id_fk";--> statement-breakpoint
ALTER TABLE "org" DROP CONSTRAINT IF EXISTS "org_pending_plan_version_id_plan_version_id_fk";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "plan";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "plan_version_id";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "limits";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "grandfathered";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "pending_plan_version_id";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "pending_plan_interval";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "pending_at";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "stripe_schedule_id";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "plan_interval";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "billing_status";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "stripe_customer_id";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "stripe_subscription_id";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "plan_renews_at";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "license_seats";--> statement-breakpoint
ALTER TABLE "org" DROP COLUMN IF EXISTS "over_seats_notified_at";--> statement-breakpoint
DROP TABLE IF EXISTS "license" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "plan_version" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "plan" CASCADE;

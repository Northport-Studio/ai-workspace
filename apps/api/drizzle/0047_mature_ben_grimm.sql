CREATE TABLE "edge_usage" (
	"org_id" text NOT NULL,
	"month" text NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"requests" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "edge_usage_org_id_month_pk" PRIMARY KEY("org_id","month")
);
--> statement-breakpoint
CREATE TABLE "hosting_domain" (
	"id" text PRIMARY KEY NOT NULL,
	"runner_id" text NOT NULL,
	"domain" text NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"method" text,
	"verified_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_error" text,
	"failed_checks" integer DEFAULT 0 NOT NULL,
	"grace_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_host" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"org_id" text NOT NULL,
	"container_id" text NOT NULL,
	"repo_id" text NOT NULL,
	"app_name" text NOT NULL,
	"port" text NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspended_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_host_label_unique" UNIQUE("label")
);
--> statement-breakpoint
ALTER TABLE "workspace" RENAME COLUMN "apps_hoster_id" TO "apps_runner_id";--> statement-breakpoint
ALTER TABLE "hosted_instance" RENAME COLUMN "hoster_id" TO "runner_id";--> statement-breakpoint
ALTER TABLE "workspace" DROP CONSTRAINT "workspace_apps_hoster_id_hoster_id_fk";
--> statement-breakpoint
ALTER TABLE "hosted_instance" DROP CONSTRAINT "hosted_instance_hoster_id_hoster_id_fk";
--> statement-breakpoint
DROP INDEX "hosted_instance_hoster_idx";--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "public_readable_names" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "public_suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org" ADD COLUMN "public_suspended_reason" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_domain" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_tls" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_max_apps" integer;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_subdomains" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_mode" text DEFAULT 'tunnel' NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_origin" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_status" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_public_error" text;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_edge" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "accepts_workspaces" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "runner" ADD COLUMN "hosting_capabilities" jsonb;--> statement-breakpoint
-- Data (docs/hosting.md, Migration): every hoster becomes a hosting-only runner with the same id, token hash and
-- device pin, so its machine reconnects over /ws/runner with the token it has, and hosted_instance rows and
-- workspace.apps_runner_id keep pointing at it.
INSERT INTO "runner" ("id", "scope", "org_id", "name", "tier", "token_hash", "version", "last_seen_at", "device_public_key", "device_machine_id_hash", "device_hostname", "device_pinned_at", "created_by", "created_at", "hosting_enabled", "hosting_domain", "hosting_tls", "accepts_workspaces", "hosting_capabilities")
SELECT "id", "scope", "org_id", "name", 'standard', "token_hash", "version", "last_seen_at", "device_public_key", "device_machine_id_hash", "device_hostname", "device_pinned_at", "created_by", "created_at", true, lower("domain"),
	CASE WHEN "tls_mode" IN ('off', 'manual', 'http01', 'dns01') THEN "tls_mode" ELSE 'off' END,
	false,
	CASE WHEN "capabilities" IS NULL THEN NULL ELSE jsonb_build_object('docker', COALESCE(("capabilities"->>'maxApps')::int, 0) > 0, 'maxApps', COALESCE(("capabilities"->>'maxApps')::int, 0), 'lastError', NULL) END
FROM "hoster";--> statement-breakpoint
-- A domain a hoster already serves stays verified (method migrated). Of two that overlap (one a parent of the other,
-- in different organizations) the older keeps it and the newer goes back to pending.
INSERT INTO "hosting_domain" ("id", "runner_id", "domain", "token", "status", "method", "verified_at", "created_at")
SELECT 'hdm_' || substr(md5(random()::text || h."id"), 1, 26), h."id", lower(h."domain"), md5(random()::text || clock_timestamp()::text || h."id"),
	CASE WHEN o."id" IS NULL THEN 'verified' ELSE 'pending' END,
	CASE WHEN o."id" IS NULL THEN 'migrated' ELSE NULL END,
	CASE WHEN o."id" IS NULL THEN now() ELSE NULL END,
	now()
FROM "hoster" h
LEFT JOIN LATERAL (
	SELECT x."id" FROM "hoster" x
	WHERE x."domain" IS NOT NULL AND x."id" <> h."id" AND COALESCE(x."org_id", '') <> COALESCE(h."org_id", '')
		AND (x."created_at" < h."created_at" OR (x."created_at" = h."created_at" AND x."id" < h."id"))
		AND (lower(h."domain") LIKE '%.' || lower(x."domain") OR lower(x."domain") LIKE '%.' || lower(h."domain"))
	LIMIT 1
) o ON true
WHERE h."domain" IS NOT NULL;--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
	FOR r IN SELECT d."domain", d."runner_id" FROM "hosting_domain" d WHERE d."status" = 'pending' AND d."method" IS NULL LOOP
		RAISE NOTICE 'hosting_domain_overlap: % (runner %) overlaps an older hoster''s domain in another organization and is pending until verified by TXT', r."domain", r."runner_id";
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "edge_usage" ADD CONSTRAINT "edge_usage_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosting_domain" ADD CONSTRAINT "hosting_domain_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_container_id_container_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."container"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_host" ADD CONSTRAINT "public_host_repo_id_repo_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hosting_domain_runner_idx" ON "hosting_domain" USING btree ("runner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hosting_domain_verified_uniq" ON "hosting_domain" USING btree (lower("domain")) WHERE "hosting_domain"."status" = 'verified';--> statement-breakpoint
CREATE INDEX "public_host_org_idx" ON "public_host" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "public_host_app_uniq" ON "public_host" USING btree ("container_id","repo_id","app_name","port");--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_apps_runner_id_runner_id_fk" FOREIGN KEY ("apps_runner_id") REFERENCES "public"."runner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_instance" ADD CONSTRAINT "hosted_instance_runner_id_runner_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."runner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hosted_instance_runner_idx" ON "hosted_instance" USING btree ("runner_id");--> statement-breakpoint
ALTER TABLE "hoster" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "hoster" CASCADE;

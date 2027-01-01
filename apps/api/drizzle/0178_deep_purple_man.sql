CREATE TABLE "feature_switch" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"feature" text NOT NULL,
	"scope" text NOT NULL,
	"scope_id" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"settings" jsonb,
	"migrated_from" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "feature_switch" ADD CONSTRAINT "feature_switch_org_id_org_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_switch" ADD CONSTRAINT "feature_switch_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "feature_switch_scope_idx" ON "feature_switch" USING btree ("org_id","feature","scope","scope_id");--> statement-breakpoint
-- Spec D5: calendar, insights, feedback and preview are core features now, not mods. Every install of their old mod,
-- from any source (By Yard, local, git, a registry copy under the same id), becomes the feature's switch, on or off as
-- it was, with its settings:
--   org             -> the org's switch
--   workspace       -> the project's switch (a workspace is a project now)
--   project         -> an old container-project's install: its project's switch, when the project had none of its own
--   user            -> the person's own switch (it can only hide the feature for them)
-- Where several installs land on one switch, an explicit off wins, then By Yard's, then the newest. No switch means on.
-- The mod_install rows (and every mod_kv value) are kept; the API keeps mapping writes of these ids onto the switch.
INSERT INTO "feature_switch" ("id", "org_id", "feature", "scope", "scope_id", "enabled", "settings", "migrated_from", "updated_by", "created_at", "updated_at")
SELECT DISTINCT ON (s."org_id", s."feature", s."scope", s."scope_id")
	'fts_' || substr(md5(s."src_id" || ':fts'), 1, 26), s."org_id", s."feature", s."scope", s."scope_id", s."enabled", s."settings", s."src_id", s."installed_by", s."created_at", s."updated_at"
FROM (
	SELECT mi."id" AS "src_id", mi."org_id", mi."mod_id" AS "feature", CASE mi."scope" WHEN 'org' THEN 'org' WHEN 'user' THEN 'user' ELSE 'project' END AS "scope", mi."scope_id", mi."enabled", mi."settings", mi."installed_by", mi."created_at", mi."updated_at", mi."source"
	FROM "mod_install" mi
	WHERE mi."mod_id" IN ('calendar', 'insights', 'feedback', 'preview') AND mi."scope" IN ('org', 'workspace', 'user')
	UNION ALL
	SELECT mi."id", mi."org_id", mi."mod_id", 'project', c."workspace_id", mi."enabled", mi."settings", mi."installed_by", mi."created_at", mi."updated_at", mi."source"
	FROM "mod_install" mi
	JOIN "container" c ON c."id" = mi."scope_id"
	WHERE mi."mod_id" IN ('calendar', 'insights', 'feedback', 'preview') AND mi."scope" = 'project'
		AND NOT EXISTS (SELECT 1 FROM "mod_install" w WHERE w."org_id" = mi."org_id" AND w."mod_id" = mi."mod_id" AND w."scope" = 'workspace' AND w."scope_id" = c."workspace_id")
) s
ORDER BY s."org_id", s."feature", s."scope", s."scope_id", s."enabled" ASC, (s."source" = 'byyard') DESC, s."updated_at" DESC
ON CONFLICT DO NOTHING;

-- Phase 5: every workspace gets one agent per provider in use (its default, then what its organization's members have
-- accounts for; all of them when nobody has any) and one default rule. Only the default agent takes the default model
-- and effort, as they name its CLI. Running it on a workspace that has agents changes nothing.
WITH defaults AS (
	SELECT w.id AS workspace_id,
		COALESCE(w.default_agent, o.default_agent) AS provider,
		CASE WHEN w.default_agent IS NOT NULL THEN w.default_model ELSE o.default_model END AS model,
		CASE WHEN w.default_agent IS NOT NULL THEN w.default_effort ELSE o.default_effort END AS effort
	FROM "workspace" w
	JOIN "org" o ON o.id = w.org_id
	WHERE NOT EXISTS (SELECT 1 FROM "workspace_agent" a WHERE a.workspace_id = w.id)
), in_use AS (
	SELECT d.workspace_id, d.provider FROM defaults d WHERE d.provider IN ('claude', 'codex', 'cursor')
	UNION
	SELECT w.id, a.provider
	FROM "workspace" w
	JOIN "org_member" m ON m.org_id = w.org_id
	JOIN "agent_account" a ON a.user_id = m.user_id
	WHERE a.provider IN ('claude', 'codex', 'cursor')
), providers AS (
	SELECT d.workspace_id, u.provider
	FROM defaults d
	JOIN in_use u ON u.workspace_id = d.workspace_id
	UNION
	SELECT d.workspace_id, p.provider
	FROM defaults d
	CROSS JOIN (VALUES ('claude'), ('codex'), ('cursor')) AS p(provider)
	WHERE NOT EXISTS (SELECT 1 FROM in_use u WHERE u.workspace_id = d.workspace_id)
)
INSERT INTO "workspace_agent" ("id", "workspace_id", "provider", "name", "model", "effort", "position")
SELECT 'wag_' || substr(md5(random()::text || p.workspace_id || p.provider), 1, 26),
	p.workspace_id,
	p.provider,
	CASE p.provider WHEN 'claude' THEN 'Claude Code' WHEN 'codex' THEN 'Codex' ELSE 'Cursor' END,
	CASE WHEN p.provider = d.provider THEN d.model END,
	CASE WHEN p.provider = d.provider THEN d.effort END,
	row_number() OVER (PARTITION BY p.workspace_id ORDER BY (p.provider IS NOT DISTINCT FROM d.provider) DESC, p.provider) - 1
FROM providers p
JOIN defaults d ON d.workspace_id = p.workspace_id;
--> statement-breakpoint
INSERT INTO "crew_rule" ("id", "workspace_id", "name", "agent_ids", "mode", "is_default", "position")
SELECT 'crw_' || substr(md5(random()::text || a.workspace_id), 1, 26),
	a.workspace_id,
	'Default',
	jsonb_agg(a.id ORDER BY a.position),
	'in_order',
	true,
	0
FROM "workspace_agent" a
WHERE NOT EXISTS (SELECT 1 FROM "crew_rule" r WHERE r.workspace_id = a.workspace_id)
GROUP BY a.workspace_id;

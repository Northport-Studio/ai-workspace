/**
 * DM38: a `secret_name` row (the name people use, `STRIPE_KEY`) for each sealed secret of an org's actions, app env
 * and monitor environments. Only views are written: the sealed rows in `secret` and `sealed_secret` are read to
 * check a value exists, never changed (their name is in their AAD). Rows already there are kept (ON CONFLICT DO
 * NOTHING), so a re-run writes nothing; two sealed rows that would share a name in one project keep the first.
 */
import { sql } from "drizzle-orm";
import { project } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";

/** A sealed row named `name` exists for the org, in either store. */
const sealedExists = (name: string) => `(
	exists (select 1 from "secret" s where s."scope" = 'org' and s."owner_id" = src.org_id and s."name" = ${name})
	or exists (select 1 from "sealed_secret" v where v."scope" = 'org' and v."owner_id" = src.org_id and v."name" = ${name})
)`;

const SOURCES: { label: string; select: string }[] = [
	{
		label: "action_secret",
		select: `select a."org_id" as org_id, a."workspace_id" as project_id, a."name" as name, 'action-secret:' || a."id" as sealed_name from "action_secret" a`,
	},
	{
		label: "app_env",
		select: `select e."org_id" as org_id, e."workspace_id" as project_id, e."name" as name, 'app-env:' || e."id" as sealed_name from "app_env" e where e."secret"`,
	},
	{
		label: "monitor_env_var",
		select: `select m."org_id" as org_id, m."workspace_id" as project_id, v."name" as name, 'monitor-env:' || v."id" as sealed_name
			from "monitor_env_var" v join "monitor_environment" m on m."id" = v."environment_id" where v."secret"`,
	},
];

export const secretNamesJob: MigrationJob = {
	name: "secret-names",
	scope: "org",
	async scopes({ db }) {
		const rows = await db.selectDistinct({ orgId: project.orgId }).from(project);
		return rows.map((r) => r.orgId);
	},
	async run({ deps, scopeId, done, progress }) {
		for (let i = done; i < SOURCES.length; i++) {
			const source = SOURCES[i]!;
			await deps.db.execute(
				sql`insert into "secret_name" ("id", "org_id", "project_id", "name", "sealed_scope", "sealed_owner", "sealed_name", "visibility")
					select 'snm_' || replace(gen_random_uuid()::text, '-', ''), src.org_id, src.project_id, src.name, 'org', src.org_id, src.sealed_name, 'owners'
					from (${sql.raw(source.select)}) src
					where src.org_id = ${scopeId} and ${sql.raw(sealedExists("src.sealed_name"))}
					on conflict do nothing`,
			);
			await progress(i + 1, SOURCES.length);
		}
	},
};

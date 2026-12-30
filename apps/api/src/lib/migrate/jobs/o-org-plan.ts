/**
 * O26: every org has a plan row. Orgs without one get `beta` (the 0173 migration did the same once; this catches orgs
 * made before it on a restored database). Only missing rows are written, so a re-run writes nothing.
 */
import { sql } from "drizzle-orm";
import type { MigrationJob } from "../registry.ts";

export const orgPlanJob: MigrationJob = {
	name: "o-org-plan",
	scope: "global",
	async scopes() {
		return [null];
	},
	async run({ deps, progress }) {
		await deps.db.execute(sql`insert into "org_plan" ("org_id", "plan") select "id", 'beta' from "org" on conflict do nothing`);
		await progress(1, 1);
	},
};

/**
 * DM20: actions, health-check flows and cron monitors become automations. Per project, each gets its `automation`
 * index row (and version 1) with its flow (`yard/flow@1`), marked `pending` until the runner writes its
 * `.yard/automations/<slug>.flow` bundle (`automations.writeBundles`, `lib/automations/bundles.ts`). The old rows are
 * not changed or removed: they keep running, and their webhooks and pings keep working, until cut-over (dual read).
 * Runs after `object-backfill`, whose automation objects (actions) it reuses.
 */
import { and, eq, exists } from "drizzle-orm";
import { dataMigration, project } from "../../../db/schema/index.ts";
import { indexLegacyAutomations } from "../../automations/index.ts";
import type { MigrationJob } from "../registry.ts";

export const flowsToAutomationsJob: MigrationJob = {
	name: "flows-to-automations",
	scope: "project",
	async scopes({ db }) {
		const backfilled = db
			.select({ one: dataMigration.id })
			.from(dataMigration)
			.where(and(eq(dataMigration.name, "object-backfill"), eq(dataMigration.scopeKind, "org"), eq(dataMigration.scopeId, project.orgId), eq(dataMigration.state, "done")));
		const rows = await db.select({ id: project.id }).from(project).where(exists(backfilled));
		return rows.map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		await indexLegacyAutomations(deps.db, scopeId!, async (done, total) => {
			if (done % 50 === 0 || done === total) await progress(done, total);
		});
		await progress(1, 1);
	},
};

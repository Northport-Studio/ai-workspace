/** DM7: every project gets a key (`YARD`), unique in its org, from its name. Projects that have one are left alone. */
import { and, asc, eq, isNull } from "drizzle-orm";
import { project } from "../../../db/schema/index.ts";
import { assignKey } from "../../project-key.ts";
import type { MigrationJob } from "../registry.ts";

export const projectKeyJob: MigrationJob = {
	name: "project-key",
	scope: "org",
	async scopes({ db }) {
		const rows = await db.selectDistinct({ orgId: project.orgId }).from(project).where(isNull(project.key));
		return rows.map((r) => r.orgId);
	},
	async run({ deps, scopeId, progress }) {
		// Keyless projects only, oldest first (the oldest gets the plain key): re-running finds nothing left to do.
		const rows = await deps.db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scopeId!), isNull(project.key))).orderBy(asc(project.createdAt));
		let done = 0;
		for (const row of rows) {
			await assignKey(deps.db, row.id);
			await progress(++done, rows.length);
		}
	},
};

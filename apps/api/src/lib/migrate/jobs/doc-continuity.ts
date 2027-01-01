/**
 * DM26: after a project's move to layout v2, the document ids its rows hold are re-pointed where they named a canvas
 * by an old address (`lib/doc-share/continuity.ts`). Doc ids themselves are kept by the move, so share links resolve
 * as before; the old values are kept as `legacy_archive` marks. Idempotent: a second run finds nothing stale.
 */
import { eq } from "drizzle-orm";
import { project } from "../../../db/schema/index.ts";
import { repairDocIds } from "../../doc-share/continuity.ts";
import type { MigrationJob } from "../registry.ts";

export const docContinuityJob: MigrationJob = {
	name: "doc-continuity",
	scope: "project",
	async scopes({ db }) {
		return (await db.select({ id: project.id }).from(project).where(eq(project.layoutVersion, 2))).map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		const report = await repairDocIds(deps.db, scopeId!);
		await progress(1, 1);
		if (report.unresolved.length) console.log(JSON.stringify({ tag: "doc_ids_unresolved", projectId: scopeId, count: report.unresolved.length }));
	},
};

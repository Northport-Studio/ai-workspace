/**
 * O35: every install of a folded By Yard mod (`@yard/shared/mod` FOLDED_MODS: tickets, plan, health-checks, actions,
 * docs, prototypes, hosting, running, everything) carries `folded_into`, and each place plan was installed has a
 * calendar install too (not since the calendar was removed). It runs the same fold an org admin can (`lib/mods/fold.ts`), for the mods the org has rows of
 * that are not yet marked. Rows are kept (the core apps' importers read the mod's `mod_kv`), nothing is deleted, and a
 * re-run finds nothing to do. Runs before `legacy-archive`.
 */
import { and, eq, inArray } from "drizzle-orm";
import { FOLDED_MODS, foldOf } from "@yard/shared/mod";
import { modInstall } from "../../../db/schema/index.ts";
import type { MigrationDeps, MigrationJob } from "../registry.ts";
import { foldMods } from "../../mods/fold.ts";

const FOLDED = Object.keys(FOLDED_MODS);

/** Per org, the folded mods with an install row that does not say where it went (or says the wrong place). */
async function unmarked(deps: MigrationDeps, orgId?: string): Promise<Map<string, string[]>> {
	const rows = await deps.db
		.selectDistinct({ orgId: modInstall.orgId, modId: modInstall.modId, foldedInto: modInstall.foldedInto })
		.from(modInstall)
		.where(and(inArray(modInstall.modId, FOLDED), orgId ? eq(modInstall.orgId, orgId) : undefined));
	const out = new Map<string, string[]>();
	for (const r of rows) {
		if (r.foldedInto === foldOf(r.modId)?.into) continue;
		const list = out.get(r.orgId) ?? [];
		if (!list.includes(r.modId)) list.push(r.modId);
		out.set(r.orgId, list);
	}
	return out;
}

export const oFoldModsJob: MigrationJob = {
	name: "o-fold-mods",
	scope: "org",
	async scopes(deps) {
		return [...(await unmarked(deps)).keys()].sort();
	},
	async run({ deps, scopeId, progress }) {
		const mods = (await unmarked(deps, scopeId!)).get(scopeId!) ?? [];
		if (mods.length) await foldMods(deps.db, scopeId!, null, { mods });
		await progress(1, 1);
	},
};

/**
 * Folding a mod into a core app (plan O59, D5): tickets and plan into Items, everything into Files, and the rest
 * `FOLDED_MODS` names. A folded mod stops being a mod (no pages, nav, views, frames, actions or systems; it can't be
 * turned on), but its id keeps resolving and the feature it was stays on, now served by the core app.
 *
 * A mod is folded when its `mod.json` says `foldedInto`, or when an org admin folded it for the org
 * (`POST /orgs/{org}/mods/fold`): every install row of it in the org gets `folded_into`, and the org gets one if it
 * had none. Plan's calendar became its own mod: each place plan was installed gets a calendar install too. Both are
 * marked `settings.foldedBy = "o59"`, so the undo takes back exactly what the fold added.
 */
import { RequestError } from "@yard/shared";
import { FOLDED_MODS, foldOf, type FoldTarget } from "@yard/shared/mod";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { modInstall } from "../../db/schema/index.ts";
import { byYardMods, foldedInto, modItemId, type ModEntry } from "./catalog.ts";

export const FOLD_MARK = "o59";

type InstallRow = typeof modInstall.$inferSelect;

/** Whether a mod is folded: its manifest says so, or an install row of it in the org does. */
export const isFolded = (entry: ModEntry, installs: InstallRow[]): boolean => foldedInto(entry, installs) !== null;

export interface FoldResult {
	folded: { id: string; into: FoldTarget; installs: number }[];
}

/** The mods a fold names by default: the By Yard ones whose `mod.json` says `foldedInto`, and those whose folder is gone. */
const defaultMods = (): string[] => {
	const shipped = byYardMods();
	return Object.keys(FOLDED_MODS).filter((id) => {
		const entry = shipped.get(id);
		return !entry || Boolean(entry.checked.manifest?.foldedInto);
	});
};

const marked = (row: Pick<InstallRow, "settings">): boolean => (row.settings as { foldedBy?: unknown } | null)?.foldedBy === FOLD_MARK;

/**
 * Fold (or, with `undo`, unfold) mods for an org. Idempotent: running it again changes nothing. Returns, per mod, the
 * install rows that now carry (or no longer carry) the fold.
 */
export async function foldMods(db: Db, orgId: string, by: string | null,options: { mods?: string[]; undo?: boolean } = {}): Promise<FoldResult> {
	const ids = [...new Set(options.mods?.length ? options.mods : defaultMods())];
	for (const id of ids) if (!foldOf(id)) throw new RequestError(400, "mod_not_foldable", `"${id}" stays a mod: it folds into nothing`);
	const folded: FoldResult["folded"] = [];
	await db.transaction(async (tx) => {
		for (const id of ids) {
			const into = foldOf(id)!.into;
			const rows = await tx.select().from(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, id)));
			if (options.undo) {
				const added = rows.filter(marked);
				if (added.length) await tx.delete(modInstall).where(inArray(modInstall.id, added.map((r) => r.id)));
				const kept = rows.filter((r) => !marked(r) && r.foldedInto !== null);
				if (kept.length) await tx.update(modInstall).set({ foldedInto: null, updatedAt: new Date() }).where(inArray(modInstall.id, kept.map((r) => r.id)));
				if (id === "plan") await tx.delete(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, "calendar"), sql`${modInstall.settings}->>'foldedBy' = ${FOLD_MARK}`));
				folded.push({ id, into, installs: added.length + kept.length });
				continue;
			}
			const stale = rows.filter((r) => r.foldedInto !== into);
			if (stale.length) await tx.update(modInstall).set({ foldedInto: into, updatedAt: new Date() }).where(inArray(modInstall.id, stale.map((r) => r.id)));
			const version = byYardMods().get(id)?.checked.manifest?.version ?? "1.0.0";
			if (!rows.some((r) => r.scope === "org" && r.scopeId === orgId)) {
				await tx
					.insert(modInstall)
					.values({ orgId, modId: id, scope: "org", scopeId: orgId, source: "byyard", version, enabled: true, foldedInto: into, settings: { foldedBy: FOLD_MARK }, installedBy: by })
					.onConflictDoNothing();
			}
			if (id === "plan") {
				// The calendar left plan as its own mod: it stays where plan was, on or off as plan was.
				const calendar = await tx.select().from(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, "calendar")));
				const calendarVersion = byYardMods().get("calendar")?.checked.manifest?.version ?? "1.0.0";
				const orgRow = rows.some((r) => r.scope === "org" && r.scopeId === orgId) ? [] : [{ scope: "org" as const, scopeId: orgId, enabled: true }];
				const places: Pick<InstallRow, "scope" | "scopeId" | "enabled">[] = [...rows, ...orgRow];
				const values = places
					.filter((p) => !calendar.some((c) => c.scope === p.scope && c.scopeId === p.scopeId))
					.map((p) => ({ orgId, modId: "calendar", scope: p.scope, scopeId: p.scopeId, itemId: modItemId(p.scope, p.scopeId), source: "byyard" as const, version: calendarVersion, enabled: p.enabled, settings: { foldedBy: FOLD_MARK }, installedBy: by }));
				if (values.length) await tx.insert(modInstall).values(values).onConflictDoNothing();
			}
			const now = await tx.select({ id: modInstall.id }).from(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, id)));
			folded.push({ id, into, installs: now.length });
		}
	});
	return { folded };
}

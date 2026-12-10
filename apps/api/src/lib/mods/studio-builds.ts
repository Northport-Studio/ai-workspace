/**
 * The Studio's outdated check on a new tag: clips from a build older than the tag get the `older than …` tag, and the
 * outputs of unpublished videos that show one go to Needs a look (their video to Needs review). The same plan the
 * Studio page makes (`outdatedPlan` in `@yard/shared/mod`); written as the Studio mod, so it shows in each history.
 */
import { newestBuild, outdatedPlan, type OutdatedPlan } from "@yard/shared/mod";
import type { StoredEntity } from "@yard/shared/contract";
import { listStoreEntities, setComponent } from "../entities/store.ts";
import type { ModPlace } from "./catalog.ts";
import type { RunDeps } from "./runner.ts";

const BY = "mod:studio";

export async function markOutdated(deps: Pick<RunDeps, "db">, place: ModPlace, tag: string): Promise<OutdatedPlan> {
	const list = (kind: string): Promise<StoredEntity[]> => listStoreEntities(deps.db, { workspaceId: place.workspaceId, kind, limit: 1000 }, null);
	const [clips, showcase, videos, outputs] = await Promise.all([list("studio.clip"), list("studio.showcase"), list("studio.video"), list("studio.output")]);
	const builds = [...clips, ...showcase].map((e) => (e.components.Source?.data as { build?: string } | undefined)?.build);
	const plan = outdatedPlan(clips, videos, outputs, newestBuild([tag, ...builds]));
	const set = (id: string, type: string, data: unknown) => setComponent(deps.db, place.workspaceId, id, { type, data, by: BY });
	for (const clip of plan.clips) await set(clip.id, "Tags", { tags: clip.tags });
	for (const output of plan.outputs) {
		await set(output.id, "Status", { state: "needs a look", label: "Needs a look", tone: "warning" });
		await set(output.id, "Text", { markdown: output.reason });
	}
	for (const id of plan.videos) await set(id, "Status", { state: "needs review", label: "Needs review", tone: "warning" });
	return plan;
}

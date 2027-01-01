/**
 * Recently deleted (A42): a photo stays there for 30 days, then the purge takes it out of the index. Nothing is
 * deleted for good here: a photo a person put away has its file moved to the project's trash (`trash.put`, where the
 * Files page can still restore it until the trash's own keeping time), and only then is its row dropped; a photo whose
 * file a scan found gone has only its row dropped (the rows are rebuildable by a scan). A project whose computer is
 * offline, or too old for the trash, is left for the next pass.
 */
import { PHOTO_TRASH_DAYS } from "@yard/shared/contract";
import { TRASH_BATCH_MAX, TRASH_FEATURE } from "@yard/shared/protocol";
import { and, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { photo, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

type Deps = Pick<AppDeps, "db" | "links">;

const DAY = 24 * 60 * 60_000;

/** Purges one project's photos trashed before `before`; how many rows went and how many files went to the trash. */
export async function purgeProjectPhotos(deps: Deps, projectId: string, before: Date): Promise<{ rows: number; trashed: number }> {
	const { db, links } = deps;
	const due = await db
		.select({ id: photo.id, path: photo.path, gone: photo.gone })
		.from(photo)
		.where(and(eq(photo.projectId, projectId), isNotNull(photo.deletedAt), lt(photo.deletedAt, before)))
		.limit(TRASH_BATCH_MAX);
	if (!due.length) return { rows: 0, trashed: 0 };
	const drop: string[] = due.filter((d) => d.gone).map((d) => d.id);
	let trashed = 0;
	const put = due.filter((d) => !d.gone);
	if (put.length) {
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, projectId));
		const runnerId = ws?.runnerId;
		if (runnerId && links.isOnline(runnerId) && (links.capabilities(runnerId)?.features ?? []).includes(TRASH_FEATURE)) {
			const r = await links.call(runnerId, "trash.put", { workspaceId: projectId, paths: put.map((p) => p.path), by: "Photos · Recently deleted" }, { timeoutMs: 120_000 });
			const failed = new Map(r.failed.map((f) => [f.id, f.code]));
			for (const p of put) {
				const code = failed.get(p.path);
				// Moved, or already gone from the folder: the row can go. Any other failure keeps it for next time.
				if (code === undefined) trashed++;
				if (code === undefined || code === "not_found") drop.push(p.id);
			}
		}
	}
	for (let i = 0; i < drop.length; i += 500) await db.delete(photo).where(and(eq(photo.projectId, projectId), inArray(photo.id, drop.slice(i, i + 500))));
	return { rows: drop.length, trashed };
}

/** Every 6 hours (leader only): each project's photos past their 30 days. */
export function startPhotoPurge(deps: AppDeps): () => void {
	return deps.scheduler.every(
		"photo-purge",
		6 * 60 * 60_000,
		async () => {
			const before = new Date(Date.now() - PHOTO_TRASH_DAYS * DAY);
			const projects = await deps.db.selectDistinct({ id: photo.projectId }).from(photo).where(and(isNotNull(photo.deletedAt), lt(photo.deletedAt, before)));
			for (const p of projects) {
				try {
					await purgeProjectPhotos(deps, p.id, before);
				} catch (err) {
					console.error(JSON.stringify({ tag: "photo_purge_failed", projectId: p.id, error: String(err) }));
				}
			}
		},
		{ firstMs: 15 * 60_000 },
	);
}

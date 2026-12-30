import { notFound } from "@yard/shared";
import { SYNC_V2_PROTOCOL } from "@yard/shared/protocol";
import { and, eq, isNotNull } from "drizzle-orm";
import { item, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { RunnerCallError } from "./link-registry.ts";

/**
 * Moves a project's folder to layout v2 on its home runner (`layout.migrate`, DM17–DM21): docs as bundles, the
 * canvas as `main.ycanvas`, each item's container folder as its `.yard/items/KEY-n.item` bundle. Editing is paused
 * (`migration_state`) while it runs; afterwards the project row says layout 2 and each item its bundle path. The
 * runner keeps a backup and a journal: a failed run resumes, and `layout.rollback` (or `yard runner layout rollback`)
 * puts the folder back. The API only asks; the runner moves the files.
 */
export async function migrateProjectLayout(deps: Pick<AppDeps, "db" | "links" | "workspaces">, workspaceId: string): Promise<{ migrated: boolean; moved: number }> {
	const { db, links } = deps;
	const [ws] = await db.select({ id: workspace.id, runnerId: workspace.runnerId, key: workspace.key, layoutVersion: workspace.layoutVersion, migrationState: workspace.migrationState }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) throw notFound("project");
	if (!ws.runnerId) throw new RunnerCallError("runner_offline", "This project is not on a computer.");
	if ((links.protocol(ws.runnerId) ?? 0) < SYNC_V2_PROTOCOL) throw new RunnerCallError("unknown_method", "The project's computer runs an older Yard; update it first.");
	if (ws.migrationState !== "live" && ws.migrationState !== "failed") throw new RunnerCallError("busy", "This project is being moved already.");
	const key = ws.key;
	const items = key
		? (await db.select({ slug: item.slug, n: item.number, title: item.title }).from(item).where(and(eq(item.projectId, workspaceId), isNotNull(item.slug)))).flatMap((i) =>
				i.slug ? [{ slug: i.slug, key, n: i.n, title: i.title.slice(0, 200) }] : [],
			)
		: [];
	await setState(deps, workspaceId, { migrationState: "paused" });
	try {
		const result = await links.call(ws.runnerId, "layout.migrate", { workspaceId, items }, { timeoutMs: 30 * 60_000 });
		await setState(deps, workspaceId, { migrationState: "live", layoutVersion: result.version });
		for (const [slug, bundle] of Object.entries(result.bundles)) {
			await db
				.update(item)
				.set({ bundlePath: `.yard/items/${bundle}` })
				.where(and(eq(item.projectId, workspaceId), eq(item.slug, slug)));
		}
		return { migrated: result.migrated, moved: result.moved };
	} catch (err) {
		await setState(deps, workspaceId, { migrationState: "failed" });
		throw err;
	}
}

async function setState(deps: Pick<AppDeps, "workspaces">, workspaceId: string, values: { migrationState: "live" | "paused" | "failed"; layoutVersion?: number }): Promise<void> {
	const row = await deps.workspaces.set(workspaceId, values);
	if (row) deps.workspaces.announce(row);
}

/**
 * Mod actions on a project's events (plan 04, "Starting a project from an outside entity"): an action listed
 * `on: [project.ready]` runs when a project gets to ready, `project.done` when it is done. It runs as the person who
 * started the project (their start approved it), with `$project` and `$from`: the stored thing the project was
 * started from (`started_from`), say a `jira.issue`, whose `Link` names the issue to move. Only actions of mods on
 * for that project run, and only those about `$from`'s kind when the action names one.
 *
 * Since W24 a mod's sync keeps items (`lib/items/external.ts`), not records: `$from` is then the item the project
 * works (or the item it was started from), shaped like a record (`components.Link.data`), with `kind: "item"` and
 * `item` its id. An action `for` one of the mod's own kinds runs on an item that mod's sync wrote.
 */
import { and, eq } from "drizzle-orm";
import { entityLink, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ContainerRow } from "../containers.ts";
import { getEntity } from "../entities/store.ts";
import { externalFrom, externalItem, externalItemOfContainer, externalOf } from "../items/external.ts";
import { activeMods } from "./catalog.ts";
import { loadProjectMods } from "./project-mods.ts";
import { runModAction, type RunDeps } from "./runner.ts";

const EVENTS: Partial<Record<ContainerRow["status"], "project.ready" | "project.done">> = { ready: "project.ready", done: "project.done" };

export async function runProjectEvent(deps: RunDeps, row: ContainerRow, orgId: string): Promise<string[]> {
	const event = EVENTS[row.status];
	const by = row.startedBy ?? row.createdBy;
	if (!event || !by) return [];
	const place = { orgId, workspaceId: row.workspaceId, userId: by, projectId: row.id };
	const [link] = await deps.db
		.select({ toKey: entityLink.toKey, toKind: entityLink.toKind })
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, row.workspaceId), eq(entityLink.fromKey, `project:${row.id}`), eq(entityLink.relation, "started_from")));
	const fromId = link && link.toKind.includes(".") ? link.toKey.slice(link.toKind.length + 1) : null;
	const stored = fromId ? await getEntity(deps.db, row.workspaceId, fromId, null).catch(() => null) : null;
	// An item about an outside thing: the one it was started from, else the one this project works.
	const startedItem = link?.toKind === "item" ? await externalItem(deps.db, row.workspaceId, link.toKey.slice("item:".length)) : null;
	const itemRow = stored ? null : (startedItem ?? (await externalItemOfContainer(deps.db, row.id)));
	const itemMod = itemRow ? externalOf(itemRow)!.mod : null;
	const from: { kind: string } | null = stored ?? (itemRow ? (externalFrom(itemRow) as { kind: string }) : null);
	const ran: string[] = [];
	await loadProjectMods(deps, place);
	for (const entry of await activeMods(deps.db, place)) {
		for (const [name, def] of Object.entries(entry.checked.manifest?.actions ?? {})) {
			if (!def.on?.includes(event)) continue;
			if (def.for && def.for !== from?.kind && !(itemMod === entry.id && def.for.startsWith(`${entry.id}.`))) continue;
			await runModAction(deps, { place, by, action: name, args: {}, approved: true, canWrite: true, scope: { $project: { id: row.id, title: row.title, slug: row.slug, status: row.status }, $from: from } }, event).catch((err) =>
				console.error(JSON.stringify({ tag: "mod_project_event_failed", action: name, containerId: row.id, error: String(err) })),
			);
			ran.push(name);
		}
	}
	return ran;
}

/** Hooks the project status changes up to mod actions. */
export function startProjectEvents(deps: AppDeps): void {
	deps.containers.statusHooks.push(async (row) => {
		const [ws] = await deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (ws) await runProjectEvent(deps, row, ws.orgId);
	});
}

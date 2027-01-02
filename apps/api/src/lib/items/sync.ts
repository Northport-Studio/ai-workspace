/**
 * Dual-write (plan D, DM12): while containers and tasks are still written by the old code, every write to one of them
 * brings its item up to date here. A container and the task that links to it are one item; a container and a task
 * that each had an item before the task linked are merged into the task's item (its number is the one people know as
 * `T-42`), and the other item is trashed with an alias from its number, never deleted. Numbers come from
 * `project.item_seq` (`allocateItemNumber`). Old identifiers (container id and slug, task id and number) get aliases
 * to the item (`lib/aliases.ts`).
 */
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { itemKey } from "@yard/shared/item";
import type { Db } from "../../db/client.ts";
import { canvasSheet, chat, container, goal, item, itemAttachment, itemCheck, itemCriterion, itemRepo, mergeQueueItem, modInstall, modKv, project, task } from "../../db/schema/index.ts";
import { type AliasRow, addAliases } from "../aliases.ts";
import { type ContainerRow, itemFromLegacy, type TaskRow } from "./legacy.ts";
import { allocateItemNumber, bumpItemSeq } from "./numbers.ts";
import { writeDescription } from "./description.ts";

export interface SyncResult {
	itemId: string;
	projectId: string;
	number: number;
	created: boolean;
	/** The item merged into this one, if this sync merged two. */
	mergedFrom: string | null;
}

/** The tables that carry `item_id` beside `container_id` while both are written (DM10). */
const ITEM_REF_TABLES = [itemRepo, itemAttachment, itemCriterion, itemCheck, mergeQueueItem, chat] as const;

/** Fills `item_id` on the rows of a container that do not have it yet. */
export async function fillItemRefs(db: Db, containerId: string, itemId: string): Promise<void> {
	for (const t of ITEM_REF_TABLES) {
		await db
			.update(t)
			.set({ itemId } as never)
			.where(and(eq(t.containerId, containerId), isNull(t.itemId)));
	}
}

async function projectOrg(db: Db, projectId: string): Promise<{ orgId: string; key: string | null } | null> {
	const [p] = await db.select({ orgId: project.orgId, key: project.key }).from(project).where(eq(project.id, projectId));
	return p ?? null;
}

/** The parent item of a container: its parent container's item, else its goal's item. */
async function parentOf(db: Db, c: ContainerRow): Promise<string | null> {
	if (c.parentId) {
		const [p] = await db.select({ id: item.id }).from(item).where(eq(item.containerId, c.parentId));
		if (p) return p.id;
	}
	if (c.goalId) {
		const [g] = await db.select({ id: item.id }).from(item).where(eq(item.legacyId, c.goalId));
		if (g) return g.id;
	}
	return null;
}

function aliasesOf(orgId: string, projectId: string, itemId: string, c: ContainerRow | null, t: TaskRow | null): AliasRow[] {
	const to = { orgId, targetKind: "item", targetId: itemId };
	const rows: AliasRow[] = [];
	if (c) rows.push({ ...to, kind: "container_id", oldValue: c.id }, { ...to, kind: "container_slug", scopeId: projectId, oldValue: c.slug });
	if (t) rows.push({ ...to, kind: "task_id", oldValue: t.id }, { ...to, kind: "task_number", scopeId: projectId, oldValue: String(t.number) });
	return rows;
}

/** Moves everything that points at item `from` to item `to`. */
async function repoint(db: Db, from: string, to: string): Promise<void> {
	for (const t of ITEM_REF_TABLES) await db.update(t).set({ itemId: to } as never).where(eq(t.itemId, from));
	await db.update(modInstall).set({ itemId: to }).where(eq(modInstall.itemId, from));
	await db.update(modKv).set({ itemId: to }).where(eq(modKv.itemId, from));
	await db.update(item).set({ parentId: to }).where(and(eq(item.parentId, from), ne(item.id, to)));
}

/**
 * Brings the item of a container, a task, or both up to date, making it if there is none. Returns null when the
 * rows are gone (a container hard-deleted: its item keeps what it had, its `container_id` cleared by the foreign key).
 */
export async function syncItem(db: Db, ref: { containerId?: string | null; taskId?: string | null }): Promise<SyncResult | null> {
	let t: TaskRow | null = null;
	let c: ContainerRow | null = null;
	if (ref.taskId) {
		[t = null] = await db.select().from(task).where(eq(task.id, ref.taskId));
		if (t?.containerId) {
			[c = null] = await db.select().from(container).where(eq(container.id, t.containerId));
			// Only the first task that links to a container is its task (the same rule as from the container's side).
			const [first] = c ? await db.select({ id: task.id }).from(task).where(eq(task.containerId, c.id)).orderBy(asc(task.createdAt), asc(task.id)).limit(1) : [];
			if (first && first.id !== t.id) c = null;
		}
	} else if (ref.containerId) {
		[c = null] = await db.select().from(container).where(eq(container.id, ref.containerId));
		// The first task that links to it is its task; a later one gets an item of its own.
		if (c) [t = null] = await db.select().from(task).where(eq(task.containerId, c.id)).orderBy(asc(task.createdAt), asc(task.id)).limit(1);
	}
	if (!t && !c) return null;
	const projectId = (t?.workspaceId ?? c?.workspaceId)!;
	const p = await projectOrg(db, projectId);
	if (!p) return null;

	const found = await db
		.select()
		.from(item)
		.where(or(t ? eq(item.taskId, t.id) : sql`false`, c ? eq(item.containerId, c.id) : sql`false`));
	let byTask = t ? (found.find((i) => i.taskId === t!.id) ?? null) : null;
	let byContainer = c ? (found.find((i) => i.containerId === c!.id) ?? null) : null;
	// The container already is another task's item: this task stands alone.
	if (t && byContainer && byContainer.taskId && byContainer.taskId !== t.id) {
		c = null;
		byContainer = null;
	}
	const fields = itemFromLegacy({ container: c, task: t });
	const parentId = c ? await parentOf(db, c) : undefined;
	let mergedFrom: string | null = null;

	return db.transaction(async (tx) => {
		const txDb = tx as unknown as Db;
		if (byTask && byContainer && byTask.id !== byContainer.id) {
			// Two items for one piece of work: the task's stays, the container's is trashed with an alias.
			mergedFrom = byContainer.id;
			await txDb.update(item).set({ containerId: null, deletedAt: sql`coalesce(${item.deletedAt}, now())` }).where(eq(item.id, byContainer.id));
			await repoint(txDb, byContainer.id, byTask.id);
			await addAliases(txDb, [{ orgId: p.orgId, kind: "item_number", scopeId: projectId, oldValue: String(byContainer.number), targetKind: "item", targetId: byTask.id }]);
			byContainer = null;
		}
		const existing = byTask ?? byContainer;
		let row: { id: string; number: number };
		let created = false;
		if (existing) {
			// A container-only item whose container a task now links to takes the task's number; its own stays an alias.
			const number = t && !existing.taskId && existing.number !== t.number ? t.number : existing.number;
			if (number !== existing.number) {
				await addAliases(txDb, [{ orgId: p.orgId, kind: "item_number", scopeId: projectId, oldValue: String(existing.number), targetKind: "item", targetId: existing.id }]);
			}
			const updates = followed(fields, existing, !!t);
			if (updates.body !== undefined && updates.body !== existing.body) {
				await writeDescription(txDb, existing, { body: updates.body ?? "", userId: t?.createdBy ?? existing.createdBy, via: "legacy" });
			}
			await txDb
				.update(item)
				.set({ ...updates, number, bundlePath: existing.bundlePath ?? `.yard/items/${itemKey(p.key, number)}.item`, ...(parentId !== undefined ? { parentId } : {}) })
				.where(eq(item.id, existing.id));
			row = { id: existing.id, number };
		} else {
			const number = t ? t.number : await allocateItemNumber(txDb, projectId);
			if (t) await bumpItemSeq(txDb, projectId, t.number);
			const [ins] = await txDb
				.insert(item)
				.values({ ...fields, orgId: p.orgId, projectId, number, bundlePath: `.yard/items/${itemKey(p.key, number)}.item`, parentId: parentId ?? null, createdAt: t?.createdAt ?? c?.createdAt })
				.returning({ id: item.id, number: item.number });
			row = ins!;
			created = true;
		}
		if (created || mergedFrom) await addAliases(txDb, aliasesOf(p.orgId, projectId, row.id, c, t));
		if (c) await fillItemRefs(txDb, c.id, row.id);
		return { itemId: row.id, projectId, number: row.number, created, mergedFrom };
	});
}

/** The person fields an item that owns them (`owns_fields`, W4) keeps whatever its container says. */
export const OWNED_FIELDS = ["title", "kind", "assigneeUserId", "milestoneId", "dueOn", "body", "createdBy"] as const;

/**
 * What a sync writes over an existing item: everything the legacy rows decide, less the person fields of an item that
 * owns them, and less the stored status when no task decides it (a container has no status of its own: a person's
 * manual move, W3, or an agent event set it, and the sync must not clear it).
 */
function followed(fields: ReturnType<typeof itemFromLegacy>, existing: { ownsFields: boolean }, hasTask: boolean): Partial<typeof fields> {
	const out: Partial<typeof fields> = { ...fields };
	if (existing.ownsFields) for (const k of OWNED_FIELDS) delete out[k];
	// Only a task says it: a container has none, and what the item was started to make (`agent-work.ts`) stays.
	if (!hasTask) delete out.agentPref;
	if (!hasTask) delete out.status;
	return out;
}

/**
 * Start work made a container for an item that had none (W4): the container's own sync made a second item for it.
 * The work item takes the container (and owns its person fields from now on); the extra one goes to the trash with an
 * alias from its number, like a merge. Returns the trashed item's id, or null when there was nothing to fold.
 */
export async function adoptContainer(db: Db, itemId: string, containerId: string): Promise<string | null> {
	return db.transaction(async (tx) => {
		const txDb = tx as unknown as Db;
		const [extra] = await txDb.select().from(item).where(and(eq(item.containerId, containerId), ne(item.id, itemId)));
		if (extra) {
			await txDb.update(item).set({ containerId: null, deletedAt: sql`coalesce(${item.deletedAt}, now())` }).where(eq(item.id, extra.id));
			await repoint(txDb, extra.id, itemId);
			await addAliases(txDb, [{ orgId: extra.orgId, kind: "item_number", scopeId: extra.projectId, oldValue: String(extra.number), targetKind: "item", targetId: itemId }]);
		}
		const [own] = await txDb.update(item).set({ containerId, ownsFields: true }).where(eq(item.id, itemId)).returning({ orgId: item.orgId, projectId: item.projectId });
		if (own) {
			const [c] = await txDb.select().from(container).where(eq(container.id, containerId));
			if (c) await addAliases(txDb, aliasesOf(own.orgId, own.projectId, itemId, c, null));
		}
		await fillItemRefs(txDb, containerId, itemId);
		return extra?.id ?? null;
	});
}

/** Makes or updates the item of a row that has no column of its own on `item` (`legacy_id`): a goal or an investigation. */
async function syncLegacy(db: Db, legacyId: string, projectId: string, fields: Omit<typeof item.$inferInsert, "orgId" | "projectId" | "number" | "legacyId">, aliasKind: "goal_id" | "sheet_id"): Promise<SyncResult | null> {
	const p = await projectOrg(db, projectId);
	if (!p) return null;
	const [existing] = await db.select({ id: item.id, number: item.number }).from(item).where(eq(item.legacyId, legacyId));
	if (existing) {
		await db.update(item).set(fields).where(eq(item.id, existing.id));
		return { itemId: existing.id, projectId, number: existing.number, created: false, mergedFrom: null };
	}
	return db.transaction(async (tx) => {
		const txDb = tx as unknown as Db;
		const number = await allocateItemNumber(txDb, projectId);
		const [ins] = await txDb
			.insert(item)
			.values({ ...fields, orgId: p.orgId, projectId, number, legacyId })
			.returning({ id: item.id });
		await addAliases(txDb, [{ orgId: p.orgId, kind: aliasKind, oldValue: legacyId, targetKind: "item", targetId: ins!.id }]);
		return { itemId: ins!.id, projectId, number, created: true, mergedFrom: null };
	});
}

/** A goal → an item of kind `goal` (DM11); the goal's projects become its children. */
export async function syncGoalItem(db: Db, goalId: string): Promise<SyncResult | null> {
	const [g] = await db.select().from(goal).where(eq(goal.id, goalId));
	if (!g) return null;
	const at = (t: Date | null) => t?.toISOString() ?? null;
	return syncLegacy(
		db,
		g.id,
		g.workspaceId,
		{
			kind: "goal",
			title: g.title,
			body: g.statement,
			slug: g.slug,
			docId: g.docId,
			createdBy: g.createdBy,
			createdAt: g.createdAt,
			status: g.state === "done" ? "done" : null,
			agentState: g.state === "running" ? "running" : g.state === "error" ? "error" : g.state === "waiting" ? "awaiting_input" : "idle",
			lifecycle: { v: 1, startedAt: at(g.createdAt), readyAt: null, mergedAt: null, closedAt: at(g.closedAt), droppedAt: null },
		},
		"goal_id",
	);
}

/** An investigation tab → an item of kind `investigation` (DM11). */
export async function syncInvestigationItem(db: Db, sheetId: string): Promise<SyncResult | null> {
	const [s] = await db.select().from(canvasSheet).where(eq(canvasSheet.id, sheetId));
	if (!s || s.kind !== "investigation") return null;
	return syncLegacy(
		db,
		s.id,
		s.workspaceId,
		{
			kind: "investigation",
			title: s.name,
			body: s.question,
			docId: s.docId,
			createdBy: s.createdBy,
			status: s.state === "finished" ? "done" : null,
			agentState: s.state === "running" ? "running" : s.state === "failed" ? "error" : "idle",
			report: s.answer ? { v: 1, text: s.answer, at: s.finishedAt?.toISOString() ?? null } : null,
		},
		"sheet_id",
	);
}

/** Sets `parent_id` of a project's container items from their containers' parents and goals (a pass after the backfill). */
export async function linkParents(db: Db, projectId: string): Promise<void> {
	await db.execute(sql`
		update "item" i set "parent_id" = coalesce(
			(select pi."id" from "item" pi where pi."container_id" = c."parent_id"),
			(select gi."id" from "item" gi where gi."legacy_id" = c."goal_id")
		)
		from "container" c
		where i."project_id" = ${projectId} and i."container_id" = c."id" and (c."parent_id" is not null or c."goal_id" is not null)
			and i."parent_id" is distinct from coalesce(
				(select pi."id" from "item" pi where pi."container_id" = c."parent_id"),
				(select gi."id" from "item" gi where gi."legacy_id" = c."goal_id")
			)`);
}

export const syncContainerItem = (db: Db, containerId: string) => syncItem(db, { containerId });
export const syncTaskItem = (db: Db, taskId: string) => syncItem(db, { taskId });

/** The items of these containers' direct children, re-parented after `liftChildren` (DM11). */
export async function syncChildItems(db: Db, parentContainerId: string): Promise<void> {
	const kids = await db.select({ id: container.id }).from(container).where(eq(container.parentId, parentContainerId));
	for (const k of kids) await syncContainerItem(db, k.id);
}

/** Item ids of containers, for callers that hold container ids. */
export async function itemIdsOfContainers(db: Db, containerIds: string[]): Promise<Map<string, string>> {
	if (containerIds.length === 0) return new Map();
	const rows = await db.select({ id: item.id, containerId: item.containerId }).from(item).where(inArray(item.containerId, containerIds));
	return new Map(rows.map((r) => [r.containerId!, r.id]));
}

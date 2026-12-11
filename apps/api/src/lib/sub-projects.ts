/**
 * Sub-projects: a project may have a parent project (`container.parent_id`) in the same workspace. The rules live here,
 * in one place, for every way a parent is set (creating a project, `yard project create`, moving one with
 * `PATCH /v1/containers/{id}`): the parent is in the same workspace, open and not deleted, the link makes no cycle, and
 * the tree stays at most `MAX_PROJECT_DEPTH` levels deep. Sub-projects are full projects of their own; they are not
 * crew children (`yard crew run`), which live inside one project's turn.
 */
import { RequestError } from "@yard/shared";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { container } from "../db/schema/index.ts";

/** A top-level project is level 1; its children 2; theirs 3. */
export const MAX_PROJECT_DEPTH = 3;

type Row = typeof container.$inferSelect;

/** How many levels the project sits at: 1 at the top. Stops at the first missing or cyclic link. */
export async function depthOf(db: Db, id: string): Promise<number> {
	let depth = 1;
	const seen = new Set<string>([id]);
	let at = (await db.select({ parentId: container.parentId }).from(container).where(eq(container.id, id)))[0]?.parentId ?? null;
	while (at && !seen.has(at) && depth <= MAX_PROJECT_DEPTH + 1) {
		seen.add(at);
		depth++;
		at = (await db.select({ parentId: container.parentId }).from(container).where(eq(container.id, at)))[0]?.parentId ?? null;
	}
	return depth;
}

/** How many levels a project's subtree has under it, itself included (1: no children). Deleted rows are not counted. */
export async function heightOf(db: Db, id: string): Promise<number> {
	let level = [id];
	let height = 0;
	const seen = new Set<string>();
	while (level.length && height <= MAX_PROJECT_DEPTH + 1) {
		height++;
		for (const one of level) seen.add(one);
		const next = await db.select({ id: container.id }).from(container).where(and(inArray(container.parentId, level), isNull(container.deletedAt)));
		level = next.map((r) => r.id).filter((one) => !seen.has(one));
	}
	return height;
}

/** Whether `ancestor` is `id` itself or above it. */
async function isAncestor(db: Db, ancestor: string, id: string): Promise<boolean> {
	const seen = new Set<string>();
	let at: string | null = id;
	while (at && !seen.has(at)) {
		if (at === ancestor) return true;
		seen.add(at);
		at = (await db.select({ parentId: container.parentId }).from(container).where(eq(container.id, at)))[0]?.parentId ?? null;
	}
	return false;
}

/**
 * The parent a project may have: checked against the workspace it is in, and (for one that exists, `child`) against
 * cycles and the depth its own subtree adds. Another workspace's project, a deleted one or one that does not exist is
 * 404, as any cross-tenant read is; a closed one, a cycle or too deep is 409.
 */
export async function checkParent(db: Db, workspaceId: string, parentId: string, child?: Pick<Row, "id"> | null): Promise<Row> {
	const [parent] = await db.select().from(container).where(and(eq(container.id, parentId), isNull(container.deletedAt), isNull(container.deletingAt)));
	if (!parent || parent.workspaceId !== workspaceId) throw new RequestError(404, "parent_not_found", "That project is not in this workspace.");
	if (parent.closedAt) throw new RequestError(409, "parent_closed", `“${parent.title}” is closed. Reopen it first, or pick another parent.`);
	if (child && (await isAncestor(db, child.id, parent.id))) throw new RequestError(409, "parent_cycle", "A project cannot be put under itself or one of its own sub-projects.");
	const below = child ? await heightOf(db, child.id) : 1;
	if ((await depthOf(db, parent.id)) + below > MAX_PROJECT_DEPTH) throw new RequestError(409, "too_deep", `Sub-projects go at most ${MAX_PROJECT_DEPTH} levels deep.`);
	return parent;
}

/**
 * Each project's children: how many are open (not closed), and how many in all (deleted ones are not counted). One
 * query for all of them; a project with no sub-projects is left out.
 */
export async function childCountsOf(db: Db, ids: readonly string[]): Promise<Map<string, { open: number; total: number }>> {
	const counts = new Map<string, { open: number; total: number }>();
	if (!ids.length) return counts;
	const rows = await db
		.select({ parentId: container.parentId, open: sql<number>`count(*) filter (where ${container.closedAt} is null)::int`, n: count() })
		.from(container)
		.where(and(inArray(container.parentId, [...ids]), isNull(container.deletedAt)))
		.groupBy(container.parentId);
	for (const r of rows) if (r.parentId) counts.set(r.parentId, { open: r.open, total: r.n });
	return counts;
}

/**
 * The project leaves the tree (deleted, or closed with its children kept): its children move up to its own parent,
 * or to the top level when it has none. `only` limits it to some children (open ones, when closing).
 */
export async function liftChildren(db: Db, row: Pick<Row, "id" | "parentId">, only?: { open?: boolean }): Promise<string[]> {
	const children = await db.select({ id: container.id, closedAt: container.closedAt }).from(container).where(and(eq(container.parentId, row.id), isNull(container.deletedAt)));
	const ids = children.filter((c) => !only?.open || !c.closedAt).map((c) => c.id);
	if (ids.length) await db.update(container).set({ parentId: row.parentId ?? null }).where(inArray(container.id, ids));
	return ids;
}

/** The open projects whose parent this one is. */
export async function openChildren(db: Db, id: string): Promise<Row[]> {
	return db.select().from(container).where(and(eq(container.parentId, id), isNull(container.deletedAt), isNull(container.closedAt))).orderBy(container.createdAt);
}

/**
 * A project's family: its parent, its siblings (the parent's other open children) and its own open children. Closed
 * and deleted ones are left out.
 */
export async function familyOf(db: Db, row: Pick<Row, "id" | "parentId" | "workspaceId">): Promise<{ parent: Row | null; siblings: Row[]; children: Row[] }> {
	const [parent] = row.parentId ? await db.select().from(container).where(and(eq(container.id, row.parentId), isNull(container.deletedAt))) : [];
	const siblings = parent ? (await openChildren(db, parent.id)).filter((c) => c.id !== row.id) : [];
	return { parent: parent && parent.workspaceId === row.workspaceId ? parent : null, siblings, children: await openChildren(db, row.id) };
}

/** What the sender of a project message is to the project receiving it, as its chat shows it ("From X (sibling)"). */
export function relationOf(sender: Pick<Row, "id" | "parentId">, receiver: Pick<Row, "id" | "parentId">): "parent" | "sibling" | "sub-project" | null {
	if (receiver.parentId && receiver.parentId === sender.id) return "parent";
	if (sender.parentId && sender.parentId === receiver.id) return "sub-project";
	if (sender.parentId && sender.parentId === receiver.parentId) return "sibling";
	return null;
}

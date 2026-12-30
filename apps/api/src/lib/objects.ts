/**
 * The object registry (plan D, DM14): one `object` row per thing a link can point at, and `object_link` between them,
 * so links and backlinks read the same whatever the thing is. Written beside `entity_link` (`lib/links.ts`) until
 * DM44. Entity keys map to objects here: `project:ctr_…` (a container) and `task:tsk_…` become their item, every
 * other kind keeps its kind and id.
 */
import { kindOfKey } from "@yard/shared/contract";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { item, object, objectLink, type ObjectLinkRelation, project } from "../db/schema/index.ts";

export type ObjectRow = typeof object.$inferSelect;

/** Kinds that are the org's, not one project's: their objects have no `project_id`. */
export const OBJECT_ORG_WIDE_KINDS: readonly string[] = ["person", "agent", "machine"];

/** An object's identity: its kind and its own id (or path). */
export interface ObjectRef {
	kind: string;
	refId: string;
}

/** The object an entity key stands for; a container or task key is its item, null while it has none. */
export async function objectRefOfKey(db: Db, key: string): Promise<ObjectRef | null> {
	const kind = kindOfKey(key);
	if (!kind) return null;
	const id = key.slice(kind.length + 1);
	if (!id) return null;
	if (kind === "project" || kind === "task") {
		const [row] = await db
			.select({ id: item.id })
			.from(item)
			.where(kind === "project" ? eq(item.containerId, id) : eq(item.taskId, id));
		return row ? { kind: "item", refId: row.id } : null;
	}
	// What were actions are automations in the new model.
	return { kind: kind === "action" ? "automation" : kind, refId: id };
}

/** The object row of `ref` in an org, made if new (title and path are refreshed when given). */
export async function ensureObject(db: Db, input: ObjectRef & { orgId: string; projectId?: string | null; title?: string | null; path?: string | null }): Promise<string> {
	const set: Record<string, unknown> = { updatedAt: sql`now()` };
	if (input.title !== undefined) set.title = input.title;
	if (input.path !== undefined) set.path = input.path;
	const [row] = await db
		.insert(object)
		.values({ orgId: input.orgId, projectId: input.projectId ?? null, kind: input.kind, refId: input.refId, title: input.title ?? null, path: input.path ?? null })
		.onConflictDoUpdate({ target: [object.orgId, object.kind, object.refId], set })
		.returning({ id: object.id });
	return row!.id;
}

/** The object of an entity key in a project (made if new); null when the key names nothing an object can stand for yet. */
export async function objectOfKey(db: Db, projectId: string, key: string): Promise<string | null> {
	const ref = await objectRefOfKey(db, key);
	if (!ref) return null;
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) return null;
	// People, agents and machines are the org's, not one project's.
	return ensureObject(db, { ...ref, orgId: p.orgId, projectId: OBJECT_ORG_WIDE_KINDS.includes(ref.kind) ? null : projectId });
}

export interface ObjectLinkTarget {
	key: string;
	relation: ObjectLinkRelation;
	quote?: string | null;
}

/**
 * Replaces what one origin links to in `object_link`, the twin of `syncLinks`: links the origin no longer makes go,
 * new ones are added. `attached` links are left alone, as there.
 */
export async function replaceObjectLinks(db: Db, input: { projectId: string; originKey: string; fromKey: string; targets: ObjectLinkTarget[]; userId?: string | null }): Promise<void> {
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, input.projectId));
	if (!p) return;
	const from = await objectOfKey(db, input.projectId, input.fromKey);
	const origin = input.originKey === input.fromKey ? from : await objectOfKey(db, input.projectId, input.originKey);
	if (!from || !origin) return;
	const wanted = new Map<string, { to: string; relation: ObjectLinkRelation; quote: string | null }>();
	for (const t of input.targets) {
		const to = await objectOfKey(db, input.projectId, t.key);
		if (!to || to === from) continue;
		wanted.set(`${t.relation}|${to}`, { to, relation: t.relation, quote: t.quote ?? null });
	}
	const existing = await db
		.select({ id: objectLink.id, to: objectLink.toObjectId, relation: objectLink.relation, from: objectLink.fromObjectId })
		.from(objectLink)
		.where(and(eq(objectLink.originObjectId, origin), sql`${objectLink.relation} <> 'attached'`));
	const stale = existing.filter((r) => r.from !== from || !wanted.has(`${r.relation}|${r.to}`));
	if (stale.length) await db.delete(objectLink).where(inArray(objectLink.id, stale.map((r) => r.id)));
	const have = new Set(existing.filter((r) => r.from === from).map((r) => `${r.relation}|${r.to}`));
	const fresh = [...wanted.entries()].filter(([k]) => !have.has(k)).map(([, v]) => v);
	if (fresh.length) {
		await db
			.insert(objectLink)
			.values(fresh.map((f) => ({ orgId: p.orgId, fromObjectId: from, toObjectId: f.to, relation: f.relation, originObjectId: origin, quote: f.quote, createdBy: input.userId ?? null })))
			.onConflictDoNothing();
	}
}

/** Removes every object link an origin wrote, or that is on a gone thing (the twins of `dropLinksOf` and `linksGone`). */
export async function dropObjectLinksOf(db: Db, projectId: string, originKey: string): Promise<void> {
	const ref = await objectRefOfKey(db, originKey);
	if (!ref) return;
	const ids = db.select({ id: object.id }).from(object).where(and(eq(object.kind, ref.kind), eq(object.refId, ref.refId), eq(object.orgId, sql`(select "org_id" from "project" where "id" = ${projectId})`)));
	await db.delete(objectLink).where(inArray(objectLink.originObjectId, ids));
}

export async function objectGone(db: Db, projectId: string, key: string): Promise<void> {
	const ref = await objectRefOfKey(db, key);
	if (!ref) return;
	await db
		.update(object)
		.set({ deletedAt: sql`now()` })
		.where(and(eq(object.kind, ref.kind), eq(object.refId, ref.refId), eq(object.orgId, sql`(select "org_id" from "project" where "id" = ${projectId})`), isNull(object.deletedAt)));
}

export interface ObjectLinkView {
	id: string;
	relation: ObjectLinkRelation;
	quote: string | null;
	/** The other end. */
	object: { id: string; kind: string; refId: string; title: string | null; deleted: boolean };
	originObjectId: string | null;
	createdAt: Date;
}

/** Links from (`out`) or to (`in`, the backlinks) an object, newest first. */
export async function linksOfObject(db: Db, orgId: string, objectId: string, dir: "out" | "in", limit = 500): Promise<ObjectLinkView[]> {
	const otherId = dir === "out" ? objectLink.toObjectId : objectLink.fromObjectId;
	const rows = await db
		.select({ link: objectLink, other: object })
		.from(objectLink)
		.innerJoin(object, eq(object.id, otherId))
		.where(and(eq(objectLink.orgId, orgId), eq(dir === "out" ? objectLink.fromObjectId : objectLink.toObjectId, objectId)))
		.orderBy(sql`${objectLink.createdAt} desc`)
		.limit(limit);
	return rows.map(({ link, other }) => ({
		id: link.id,
		relation: link.relation,
		quote: link.quote,
		object: { id: other.id, kind: other.kind, refId: other.refId, title: other.title, deleted: other.deletedAt !== null },
		originObjectId: link.originObjectId,
		createdAt: link.createdAt,
	}));
}

/** What links to the thing `ref` names in the org (its backlinks); empty when it has no object yet. */
export async function backlinks(db: Db, orgId: string, ref: ObjectRef): Promise<ObjectLinkView[]> {
	const [o] = await db
		.select({ id: object.id })
		.from(object)
		.where(and(eq(object.orgId, orgId), eq(object.kind, ref.kind), eq(object.refId, ref.refId)));
	return o ? linksOfObject(db, orgId, o.id, "in") : [];
}

/** Every link on an object, either way. */
export async function allLinksOfObject(db: Db, orgId: string, objectId: string): Promise<{ outgoing: ObjectLinkView[]; incoming: ObjectLinkView[] }> {
	const [outgoing, incoming] = await Promise.all([linksOfObject(db, orgId, objectId, "out"), linksOfObject(db, orgId, objectId, "in")]);
	return { outgoing, incoming };
}

/** Object ids of items, made if new: for callers that hold item ids. */
export async function itemObjects(db: Db, itemIds: string[]): Promise<Map<string, string>> {
	if (itemIds.length === 0) return new Map();
	const rows = await db.select({ id: item.id, orgId: item.orgId, projectId: item.projectId, title: item.title }).from(item).where(inArray(item.id, itemIds));
	const out = new Map<string, string>();
	for (const r of rows) out.set(r.id, await ensureObject(db, { kind: "item", refId: r.id, orgId: r.orgId, projectId: r.projectId, title: r.title }));
	return out;
}


/** Attaches (or detaches) one thing to another in `object_link`, the twin of `attachThings`/`detachThing`. Never throws. */
export async function mirrorAttached(db: Db, projectId: string, toKey: string, thingKeys: string[], attached: boolean, userId: string | null): Promise<void> {
	try {
		const from = await objectOfKey(db, projectId, toKey);
		if (!from) return;
		const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
		for (const key of thingKeys) {
			const to = await objectOfKey(db, projectId, key);
			if (!to || !p) continue;
			if (attached) await db.insert(objectLink).values({ orgId: p.orgId, fromObjectId: from, toObjectId: to, relation: "attached", originObjectId: from, createdBy: userId }).onConflictDoNothing();
			else await db.delete(objectLink).where(and(eq(objectLink.fromObjectId, from), eq(objectLink.toObjectId, to), eq(objectLink.relation, "attached")));
		}
	} catch (err) {
		console.error(JSON.stringify({ tag: "object_link_mirror_failed", op: attached ? "attach" : "detach", error: String(err) }));
	}
}

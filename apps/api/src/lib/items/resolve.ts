/**
 * Finding an item by anything people or old links call it (plan D, DM12): its id, `KEY-n` (also under an old project
 * key), `T-42` or a bare number in a project, an old task or container id, or a container slug. A current identifier
 * wins over an alias; an identifier that only an alias knows comes back with `redirected` so the caller can send the
 * reader to the current key. Always inside one org: never resolves across tenants.
 */
import { parseItemKey } from "@yard/shared/item";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { type AliasKind, alias, container, item } from "../../db/schema/index.ts";
import { projectByKey } from "../project-key.ts";

export interface ResolvedItem {
	id: string;
	projectId: string;
	number: number;
	/** Found through an alias or an old key: the reader should be sent to the current key. */
	redirected: boolean;
}

type ItemRow = { id: string; projectId: string; number: number };
const cols = { id: item.id, projectId: item.projectId, number: item.number };

async function one(q: Promise<ItemRow[]>, redirected: boolean): Promise<ResolvedItem | null> {
	const [r] = await q;
	return r ? { ...r, redirected } : null;
}

async function byAlias(db: Db, orgId: string, kind: AliasKind, value: string, scopeId: string | null): Promise<ResolvedItem | null> {
	const [a] = await db
		.select({ id: alias.targetId })
		.from(alias)
		.where(and(eq(alias.orgId, orgId), eq(alias.kind, kind), eq(alias.targetKind, "item"), eq(alias.oldValue, value), scopeId ? eq(alias.scopeId, scopeId) : sql`true`))
		.orderBy(desc(alias.createdAt))
		.limit(1);
	return a ? one(db.select(cols).from(item).where(and(eq(item.orgId, orgId), eq(item.id, a.id))), true) : null;
}

async function byNumber(db: Db, orgId: string, projectId: string, n: number, redirected: boolean): Promise<ResolvedItem | null> {
	const live = and(eq(item.orgId, orgId), eq(item.projectId, projectId), eq(item.number, n));
	// A live item holds the number; one merged away (trashed) gives way to the alias of where it went.
	return (
		(await one(db.select(cols).from(item).where(and(live, isNull(item.deletedAt))), redirected)) ??
		(await byAlias(db, orgId, "item_number", String(n), projectId)) ??
		(await byAlias(db, orgId, "task_number", String(n), projectId)) ??
		(await one(db.select(cols).from(item).where(live), redirected))
	);
}

/** The item `ref` names in `orgId` (and `projectId` for numbers and slugs); null: nothing in this org. */
export async function resolveItem(db: Db, orgId: string, ref: string, projectId: string | null = null): Promise<ResolvedItem | null> {
	const value = ref.trim();
	if (!value) return null;
	if (value.startsWith("itm_")) return one(db.select(cols).from(item).where(and(eq(item.orgId, orgId), eq(item.id, value))), false);
	if (value.startsWith("tsk_")) return (await one(db.select(cols).from(item).where(and(eq(item.orgId, orgId), eq(item.taskId, value))), true)) ?? byAlias(db, orgId, "task_id", value, null);
	if (value.startsWith("ctr_")) return (await one(db.select(cols).from(item).where(and(eq(item.orgId, orgId), eq(item.containerId, value))), true)) ?? byAlias(db, orgId, "container_id", value, null);
	const key = parseItemKey(value);
	if (key && key.key !== "T") {
		const p = await projectByKey(db, orgId, key.key);
		if (p) return byNumber(db, orgId, p.id, key.number, !p.current);
	}
	if (!projectId) return null;
	const n = /^(?:[Tt]-)?(\d{1,9})$/.exec(value)?.[1];
	if (n) return byNumber(db, orgId, projectId, Number(n), value.toUpperCase().startsWith("T-"));
	// A container slug: the live container's item, else the newest alias.
	const [c] = await db
		.select({ id: container.id })
		.from(container)
		.where(and(eq(container.workspaceId, projectId), eq(container.slug, value), isNull(container.deletedAt)))
		.limit(1);
	if (c) {
		const found = await one(db.select(cols).from(item).where(and(eq(item.orgId, orgId), eq(item.containerId, c.id))), true);
		if (found) return found;
	}
	return byAlias(db, orgId, "container_slug", value, projectId);
}

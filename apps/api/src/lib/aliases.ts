/**
 * Old identifiers that still resolve after the model change (plan D, DM4). A current identifier always wins over an
 * alias; of aliases, the newest. Lookups are always inside one org: an alias never crosses tenants.
 */
import { planHref, projectHref, workspaceHref } from "@yard/shared";
import type { ResolvedAlias } from "@yard/shared/contract";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { type AliasKind, alias, container, conversation, item, org, project, task } from "../db/schema/index.ts";
import { projectByKey } from "./project-key.ts";

export interface AliasRow {
	orgId: string;
	kind: AliasKind;
	scopeId?: string | null;
	oldValue: string;
	targetKind: string;
	targetId: string;
	targetPath?: string | null;
}

/** Records old identifiers; a value that already has an alias now points at the new target (the newest wins). */
export async function addAliases(db: Db, rows: AliasRow[]): Promise<void> {
	if (rows.length === 0) return;
	await db
		.insert(alias)
		.values(rows.map((r) => ({ ...r, scopeId: r.scopeId ?? null, targetPath: r.targetPath ?? null })))
		.onConflictDoUpdate({
			target: [alias.orgId, alias.kind, alias.scopeId, alias.oldValue],
			set: { targetKind: sql`excluded.target_kind`, targetId: sql`excluded.target_id`, targetPath: sql`excluded.target_path`, createdAt: sql`now()` },
		});
}

type Target = { kind: string; id: string; path: string | null };

/** What the identifier names now, by its current form. */
async function current(db: Db, orgId: string, kind: AliasKind, value: string, projectId: string | null): Promise<Target | null> {
	const one = async (q: Promise<{ id: string }[]>, targetKind: string) => {
		const [row] = await q;
		return row ? { kind: targetKind, id: row.id, path: null } : null;
	};
	switch (kind) {
		case "project_key": {
			const found = await projectByKey(db, orgId, value);
			return found?.current ? { kind: "project", id: found.id, path: null } : null;
		}
		case "workspace_slug":
			return one(db.select({ id: project.id }).from(project).where(and(eq(project.orgId, orgId), eq(project.slug, value))), "project");
		case "container_slug":
			if (!projectId) return null;
			return one(db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, projectId), eq(container.slug, value), isNull(container.deletedAt))).limit(1), "container");
		case "container_id":
			return one(db.select({ id: container.id }).from(container).innerJoin(project, eq(project.id, container.workspaceId)).where(and(eq(project.orgId, orgId), eq(container.id, value))), "container");
		case "task_number": {
			const n = Number(value.replace(/^[A-Za-z]+-/, ""));
			if (!projectId || !Number.isInteger(n)) return null;
			return one(db.select({ id: task.id }).from(task).where(and(eq(task.workspaceId, projectId), eq(task.number, n))), "task");
		}
		case "task_id":
			return one(db.select({ id: task.id }).from(task).innerJoin(project, eq(project.id, task.workspaceId)).where(and(eq(project.orgId, orgId), eq(task.id, value))), "task");
		case "conversation_id":
			// An archived one is not current: a merged DM (DM9) is archived with an alias to the one it became.
			return one(db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.orgId, orgId), eq(conversation.id, value), isNull(conversation.archivedAt))), "conversation");
		default:
			return null;
	}
}

/** The current target of `value` in `orgId`: its current form first, then the newest alias. Null: nothing in this org. */
export async function resolveAlias(db: Db, orgId: string, kind: AliasKind, value: string, projectId: string | null = null): Promise<Target | null> {
	const now = await current(db, orgId, kind, value, projectId);
	if (now) return now;
	const [row] = await db
		.select({ kind: alias.targetKind, id: alias.targetId, path: alias.targetPath })
		.from(alias)
		.where(and(eq(alias.orgId, orgId), eq(alias.kind, kind), eq(alias.oldValue, kind === "project_key" ? value.toUpperCase() : value), projectId ? eq(alias.scopeId, projectId) : sql`true`))
		.orderBy(desc(alias.createdAt))
		.limit(1);
	if (row) return row;
	if (kind === "project_key") {
		const old = await projectByKey(db, orgId, value);
		if (old) return { kind: "project", id: old.id, path: null };
	}
	if (kind === "conversation_id") {
		const [archived] = await db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.orgId, orgId), eq(conversation.id, value)));
		if (archived) return { kind: "conversation", id: archived.id, path: null };
	}
	return null;
}

/** Where the web opens a target; null when it has no page of its own. */
export async function targetHref(db: Db, orgId: string, target: Target): Promise<string | null> {
	const [o] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, orgId));
	if (!o) return null;
	if (target.kind === "project") {
		const [p] = await db.select({ slug: project.slug }).from(project).where(eq(project.id, target.id));
		return p ? workspaceHref(o.slug, p.slug) : null;
	}
	if (target.kind === "container") {
		const [c] = await db.select({ slug: container.slug, ws: project.slug }).from(container).innerJoin(project, eq(project.id, container.workspaceId)).where(eq(container.id, target.id));
		return c ? projectHref(o.slug, c.ws, c.slug) : null;
	}
	if (target.kind === "task") {
		const [t] = await db.select({ ws: project.slug }).from(task).innerJoin(project, eq(project.id, task.workspaceId)).where(eq(task.id, target.id));
		return t ? planHref(o.slug, t.ws, { task: target.id }) : null;
	}
	return null;
}

/** A target's name in the new addresses (DM40): a project's key, or the `KEY-n` of the item a container or task became. */
export async function targetRef(db: Db, target: Target): Promise<string | null> {
	if (target.kind === "project") {
		const [p] = await db.select({ key: project.key }).from(project).where(eq(project.id, target.id));
		return p?.key ?? null;
	}
	if (target.kind === "container" || target.kind === "task") {
		const [row] = await db
			.select({ key: project.key, number: item.number })
			.from(item)
			.innerJoin(project, eq(project.id, item.projectId))
			.where(target.kind === "container" ? eq(item.containerId, target.id) : eq(item.taskId, target.id))
			.limit(1);
		return row?.key ? `${row.key}-${row.number}` : null;
	}
	return null;
}

export async function resolveForWeb(db: Db, orgId: string, kind: AliasKind, value: string, projectId: string | null): Promise<ResolvedAlias | null> {
	const target = await resolveAlias(db, orgId, kind, value, projectId);
	return target ? { target, href: await targetHref(db, orgId, target), ref: await targetRef(db, target) } : null;
}

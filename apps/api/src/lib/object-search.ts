/**
 * Search over the object registry and the mention resolver (plan D, DM15). One search serves the command palette and
 * Files search: every kind (`item`, `doc`, `automation`, `file`, `person`, `agent`…) by title, path or `KEY-n`,
 * limited to what the caller may open:
 *
 * - a project's objects only in projects the caller can see (the same rule as the project list);
 * - org-wide objects (people, agents, machines) to any member;
 * - a thing indexed as private (`search_document.visible_to`) only to the people it names, and never to an agent
 *   (`forAgent`: a key-held caller is a tool working for someone; it gets what is shared, R9).
 */
import { effectiveWorkspaceRole, type OrgRole } from "@yard/shared";
import { mentionTokens, type MentionResolveResult, type ObjectSearchHit } from "@yard/shared/contract";
import { and, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agent, item, object, orgMember, project, projectMember, runner, searchDocument, user } from "../db/schema/index.ts";
import { ensureObject } from "./objects.ts";
import { projectByKey } from "./project-key.ts";
import { likeContains } from "./search.ts";
import { personalPolicy } from "./workspace-scope.ts";

export interface SearchCaller {
	orgId: string;
	userId: string;
	orgRole: OrgRole;
	/** The caller is an agent or tool: private things are left out even when the person may see them. */
	forAgent?: boolean;
}

export const OBJECT_SEARCH_MAX = 50;
export const ITEM_KEY = /^#?([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})$/;

/** The projects of the org the caller can open (not archived). */
export async function visibleProjects(db: Db, caller: SearchCaller): Promise<Map<string, { key: string | null }>> {
	const rows = await db.select().from(project).where(and(eq(project.orgId, caller.orgId), ne(project.status, "archived")));
	const grants = new Map(
		(rows.length ? await db.select().from(projectMember).where(and(eq(projectMember.userId, caller.userId), inArray(projectMember.workspaceId, rows.map((r) => r.id)))) : []).map((g) => [g.workspaceId, g.role]),
	);
	const runnerIds = [...new Set(rows.map((r) => r.runnerId).filter((id): id is string => !!id))];
	const runners = new Map((runnerIds.length ? await db.select().from(runner).where(inArray(runner.id, runnerIds)) : []).map((r) => [r.id, r]));
	const out = new Map<string, { key: string | null }>();
	for (const row of rows) {
		const role = effectiveWorkspaceRole({ orgRole: caller.orgRole, memberRole: grants.get(row.id) ?? null, orgAccess: row.orgAccess, personalRunner: personalPolicy(row.runnerId ? runners.get(row.runnerId) : null), userId: caller.userId });
		if (role) out.set(row.id, { key: row.key });
	}
	return out;
}

type ObjectRow = typeof object.$inferSelect;

/** Keeps the objects the caller may see by `visible_to` (agents: only those shared with everyone). */
export async function privacyFilter(db: Db, caller: SearchCaller, rows: ObjectRow[]): Promise<ObjectRow[]> {
	const scoped = rows.filter((r) => r.projectId);
	if (!scoped.length) return rows;
	const keys = [...new Set(scoped.map((r) => `${r.kind}:${r.refId}`))];
	const docs = await db
		.select({ workspaceId: searchDocument.workspaceId, entityKey: searchDocument.entityKey, visibleTo: searchDocument.visibleTo })
		.from(searchDocument)
		.where(and(inArray(searchDocument.workspaceId, [...new Set(scoped.map((r) => r.projectId!))]), inArray(searchDocument.entityKey, keys), sql`${searchDocument.visibleTo} is not null`));
	if (!docs.length) return rows;
	const hidden = new Set(docs.filter((d) => caller.forAgent || !d.visibleTo!.includes(caller.userId)).map((d) => `${d.workspaceId}|${d.entityKey}`));
	return rows.filter((r) => !r.projectId || !hidden.has(`${r.projectId}|${r.kind}:${r.refId}`));
}

export async function hitsOf(db: Db, rows: ObjectRow[], projects: Map<string, { key: string | null }>): Promise<ObjectSearchHit[]> {
	const itemIds = rows.filter((r) => r.kind === "item").map((r) => r.refId);
	const items = new Map((itemIds.length ? await db.select({ id: item.id, number: item.number, title: item.title }).from(item).where(inArray(item.id, itemIds)) : []).map((i) => [i.id, i]));
	return rows.map((r) => {
		const projectKey = r.projectId ? (projects.get(r.projectId)?.key ?? null) : null;
		const it = r.kind === "item" ? items.get(r.refId) : undefined;
		return {
			id: r.id,
			kind: r.kind,
			refId: r.refId,
			projectId: r.projectId,
			projectKey,
			title: it?.title ?? r.title,
			path: r.path,
			key: it && projectKey ? `${projectKey}-${it.number}` : null,
			updatedAt: r.updatedAt.toISOString(),
		};
	});
}

/** The item `KEY-n` names (an earlier key of the project too), as an object; null when none or not visible. */
export async function itemOfKey(db: Db, caller: SearchCaller, projects: Map<string, { key: string | null }>, key: string, number: number): Promise<ObjectRow | null> {
	const p = await projectByKey(db, caller.orgId, key.toUpperCase());
	if (!p || !projects.has(p.id)) return null;
	const [it] = await db.select().from(item).where(and(eq(item.projectId, p.id), eq(item.number, number)));
	if (!it) return null;
	const id = await ensureObject(db, { kind: "item", refId: it.id, orgId: caller.orgId, projectId: p.id, title: it.title });
	const [row] = await db.select().from(object).where(eq(object.id, id));
	return row && !row.deletedAt ? row : null;
}

export interface ObjectSearchInput {
	q: string;
	kinds?: string[];
	/** Only this project's objects (and org-wide ones). */
	projectId?: string;
	limit?: number;
}

/** Objects matching `q` by title, path or `KEY-n`, newest first; an exact `KEY-n` comes first. */
export async function searchObjects(db: Db, caller: SearchCaller, input: ObjectSearchInput): Promise<ObjectSearchHit[]> {
	const limit = Math.min(Math.max(input.limit ?? 20, 1), OBJECT_SEARCH_MAX);
	const projects = await visibleProjects(db, caller);
	const inProjects = input.projectId ? (projects.has(input.projectId) ? [input.projectId] : []) : [...projects.keys()];
	const q = input.q.trim();
	const exact: ObjectRow[] = [];
	const key = ITEM_KEY.exec(q);
	if (key && (!input.kinds?.length || input.kinds.includes("item"))) {
		const row = await itemOfKey(db, caller, projects, key[1]!, Number(key[2]));
		if (row && (!input.projectId || row.projectId === input.projectId)) exact.push(row);
	}
	const where: SQL[] = [eq(object.orgId, caller.orgId), isNull(object.deletedAt), isNull(object.archivedAt), inProjects.length ? or(isNull(object.projectId), inArray(object.projectId, inProjects))! : isNull(object.projectId)];
	if (input.kinds?.length) where.push(inArray(object.kind, input.kinds));
	if (q) {
		const like = likeContains(q.replace(/^#/, ""));
		// An item's title lives on the item; the registry's copy may lag behind a rename.
		const itemTitle = sql`exists (select 1 from ${item} where ${item.id} = ${object.refId} and ${object.kind} = 'item' and ${item.title} ilike ${like})`;
		where.push(or(ilike(object.title, like), ilike(object.path, like), itemTitle)!);
	}
	const rows = await db
		.select()
		.from(object)
		.where(and(...where))
		.orderBy(desc(object.updatedAt))
		.limit(limit * 2);
	const seen = new Set(exact.map((r) => r.id));
	const visible = await privacyFilter(db, caller, [...exact, ...rows.filter((r) => !seen.has(r.id))]);
	return hitsOf(db, visible.slice(0, limit), projects);
}

/** The person or agent `@name` names in the org: an address, a person's name or first name, or an agent's name. */
async function actorOfName(db: Db, caller: SearchCaller, name: string): Promise<ObjectRow | null> {
	const n = name.toLowerCase();
	const [a] = await db
		.select({ id: agent.id, name: agent.name })
		.from(agent)
		.where(and(eq(agent.orgId, caller.orgId), or(sql`lower(${agent.name}) = ${n}`, sql`lower(replace(${agent.name}, ' ', '-')) = ${n}`)));
	const people = a
		? []
		: await db
				.select({ id: user.id, name: user.name, email: user.email })
				.from(user)
				.innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.orgId, caller.orgId)))
				.where(n.includes("@") ? eq(user.email, n) : or(sql`lower(${user.name}) = ${n}`, sql`lower(replace(${user.name}, ' ', '-')) = ${n}`, sql`lower(split_part(${user.name}, ' ', 1)) = ${n}`));
	// A first name two people share names no one.
	const person = people.length === 1 ? people[0]! : null;
	const ref = a ? { kind: "agent", refId: a.id, title: a.name } : person ? { kind: "person", refId: person.id, title: person.name } : null;
	if (!ref) return null;
	const id = await ensureObject(db, { ...ref, orgId: caller.orgId, projectId: null });
	const [row] = await db.select().from(object).where(eq(object.id, id));
	return row ?? null;
}

/** Every `@person`, `@agent` and `#KEY-n` in `text`, with the object each names (null: nothing the caller may see). */
export async function resolveMentions(db: Db, caller: SearchCaller, text: string): Promise<MentionResolveResult> {
	const tokens = mentionTokens(text).slice(0, 100);
	if (!tokens.length) return { mentions: [] };
	const projects = await visibleProjects(db, caller);
	const mentions: MentionResolveResult["mentions"] = [];
	for (const t of tokens) {
		let row: ObjectRow | null = null;
		if (t.kind === "item") {
			const m = ITEM_KEY.exec(t.name);
			if (m) row = await itemOfKey(db, caller, projects, m[1]!, Number(m[2]));
		} else row = await actorOfName(db, caller, t.name);
		const visible = row ? await privacyFilter(db, caller, [row]) : [];
		const [hit] = visible.length ? await hitsOf(db, visible, projects) : [];
		mentions.push({ text: t.text, start: t.start, end: t.end, object: hit ?? null });
	}
	return { mentions };
}

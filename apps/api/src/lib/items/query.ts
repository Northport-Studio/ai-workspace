/**
 * Reading items for lists and pages (plan W, W2): the DTOs of the contract (`contract/items.ts`), and a list with
 * filter tokens (`item/query.ts`), counts per group over the whole filter, and a keyset cursor. Only the projects
 * the caller may open are ever read: the caller passes them in.
 */
import type { Item, ItemDetail, ItemGroup, ItemList, ItemOutputs, ItemQuery, ItemSummary } from "@yard/shared/contract";
import { decodeCursor, encodeCursor, ITEM_GROUPS, itemFilter, itemKey, ITEM_PRIORITIES, priorityName, priorityValue } from "@yard/shared/item";
import { aliasedTable, type AnyColumn, and, asc, desc, eq, ilike, inArray, isNotNull, isNull, notInArray, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { alias, item, itemLabel, itemRelation, itemRepo, label, machine, object, objectLink, project, repo, run, user } from "../../db/schema/index.ts";
import { readDescription } from "./description.ts";
import type { ItemRow } from "./write.ts";

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function itemSummary(row: ItemRow, projectKey: string | null): ItemSummary {
	return {
		id: row.id,
		key: itemKey(projectKey, row.number),
		projectId: row.projectId,
		orgId: row.orgId,
		number: row.number,
		kind: row.kind,
		title: row.title,
		status: row.derivedStatus,
		statusReason: (row.derivedReason ?? "planned") as ItemSummary["statusReason"],
		statusOverride: row.statusOverride,
		agentState: row.agentState,
		priority: priorityName(row.priority),
		parentId: row.parentId,
		assigneeUserId: row.assigneeUserId,
		assigneeAgentId: row.assigneeAgentId,
		milestoneId: row.milestoneId,
		dueOn: row.dueOn,
		containerId: row.containerId,
		deletedAt: iso(row.deletedAt),
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

export function itemDto(row: ItemRow, projectKey: string | null): Item {
	return {
		...itemSummary(row, projectKey),
		slug: row.slug,
		bundlePath: row.bundlePath,
		accountId: row.accountId,
		remoteMachineId: row.remoteMachineId,
		repoIds: row.repoIds ?? [],
		containerId: row.containerId,
		taskId: row.taskId,
		lifecycle: row.lifecycle ?? null,
		plan: row.plan ?? null,
		progress: row.progress ?? null,
		report: row.report ?? null,
		links: row.links ?? null,
		needs: row.needs ?? null,
		review: row.review ?? null,
	};
}

/** The keys of projects, by id. */
export async function projectKeys(db: Db, ids: string[]): Promise<Map<string, string | null>> {
	if (ids.length === 0) return new Map();
	const rows = await db.select({ id: project.id, key: project.key }).from(project).where(inArray(project.id, [...new Set(ids)]));
	return new Map(rows.map((r) => [r.id, r.key]));
}

type ItemExtras = Pick<ItemSummary, "labels" | "blockedBy" | "run">;

/**
 * What a row shows beside its fields (wave 18): its labels, the open items blocking it (`blocks` relations whose
 * blocker is neither done nor in the trash), and its latest run with the machine's name. One query each, for a page.
 */
export async function itemExtras(db: Db, ids: string[]): Promise<Map<string, Required<ItemExtras>>> {
	const out = new Map<string, Required<ItemExtras>>(ids.map((id) => [id, { labels: [], blockedBy: [], run: null }]));
	if (ids.length === 0) return out;
	const labels = await db
		.select({ itemId: itemLabel.itemId, id: label.id, name: label.name, color: label.color })
		.from(itemLabel)
		.innerJoin(label, eq(label.id, itemLabel.labelId))
		.where(inArray(itemLabel.itemId, ids))
		.orderBy(asc(sql`lower(${label.name})`));
	for (const l of labels) out.get(l.itemId)?.labels.push({ id: l.id, name: l.name, color: l.color });
	const blocker = aliasedTable(item, "blocker");
	const blocks = await db
		.select({ itemId: itemRelation.toItemId, id: blocker.id, projectId: blocker.projectId, number: blocker.number })
		.from(itemRelation)
		.innerJoin(blocker, eq(blocker.id, itemRelation.fromItemId))
		.where(and(inArray(itemRelation.toItemId, ids), eq(itemRelation.kind, "blocks"), isNull(blocker.deletedAt), sql`${blocker.derivedStatus} not in ('done', 'dropped')`))
		.orderBy(asc(blocker.number));
	const keys = await projectKeys(db, blocks.map((b) => b.projectId));
	for (const b of blocks) out.get(b.itemId)?.blockedBy.push({ id: b.id, key: itemKey(keys.get(b.projectId) ?? null, b.number) });
	const runs = await db
		.selectDistinctOn([run.itemId], { itemId: run.itemId, id: run.id, number: run.number, status: run.status, machine: machine.name })
		.from(run)
		.leftJoin(machine, eq(machine.id, run.machineId))
		.where(inArray(run.itemId, ids))
		.orderBy(run.itemId, desc(run.number));
	for (const r of runs) {
		const e = r.itemId ? out.get(r.itemId) : undefined;
		if (e) e.run = { id: r.id, number: r.number, status: r.status, machine: r.machine ?? null };
	}
	return out;
}

/** Summaries with their extras. */
export async function itemSummaries(db: Db, rows: ItemRow[], keys: Map<string, string | null>): Promise<ItemSummary[]> {
	const extras = await itemExtras(db, rows.map((r) => r.id));
	return rows.map((r) => ({ ...itemSummary(r, keys.get(r.projectId) ?? null), ...extras.get(r.id) }));
}

/** The item's page: the row, its live children, and the old keys that still open it. */
export async function itemDetail(db: Db, row: ItemRow): Promise<ItemDetail> {
	const keys = await projectKeys(db, [row.projectId]);
	const children = await db.select().from(item).where(and(eq(item.parentId, row.id), isNull(item.deletedAt))).orderBy(asc(item.number));
	const childKeys = await projectKeys(db, children.map((c) => c.projectId));
	const olds = await db.select({ kind: alias.kind, scopeId: alias.scopeId, oldValue: alias.oldValue }).from(alias).where(and(eq(alias.orgId, row.orgId), eq(alias.targetKind, "item"), eq(alias.targetId, row.id)));
	const scopeKeys = await projectKeys(db, olds.map((a) => a.scopeId).filter((s): s is string => !!s));
	const aliases = olds.flatMap((a) => (a.kind === "item_number" && a.scopeId ? [itemKey(scopeKeys.get(a.scopeId) ?? null, Number(a.oldValue))] : a.kind === "task_number" ? [`T-${a.oldValue}`] : []));
	const extras = await itemExtras(db, [row.id]);
	return { item: { ...itemDto(row, keys.get(row.projectId) ?? null), ...extras.get(row.id) }, description: await readDescription(db, row), children: await itemSummaries(db, children, childKeys), outputs: await itemOutputs(db, row), aliases };
}

/**
 * What the item made: its checkouts' branches and pull requests, the things its object has `made` links to (files,
 * docs, prototypes the agent wrote), and when its report was written. Null when it has made nothing yet.
 */
export async function itemOutputs(db: Db, row: ItemRow): Promise<ItemOutputs | null> {
	const repoOf = row.containerId ? or(eq(itemRepo.itemId, row.id), eq(itemRepo.containerId, row.containerId)) : eq(itemRepo.itemId, row.id);
	const branches = await db.select({ repo: repo.fullName, branch: itemRepo.branch, prUrl: itemRepo.prUrl }).from(itemRepo).innerJoin(repo, eq(repo.id, itemRepo.repoId)).where(repoOf).orderBy(asc(repo.fullName));
	const [self] = await db.select({ id: object.id }).from(object).where(and(eq(object.orgId, row.orgId), eq(object.kind, "item"), eq(object.refId, row.id)));
	const made = self
		? await db
				.select({ kind: object.kind, refId: object.refId, path: object.path })
				.from(objectLink)
				.innerJoin(object, eq(object.id, objectLink.toObjectId))
				.where(and(eq(objectLink.fromObjectId, self.id), sql`${objectLink.relation} = 'made'`, isNull(object.deletedAt)))
				.orderBy(asc(objectLink.createdAt))
		: [];
	const files = [...new Set(made.map((m) => m.path ?? `${m.kind}:${m.refId}`))];
	const reportAt = typeof row.report?.at === "string" ? row.report.at : null;
	if (!branches.length && !files.length && !reportAt) return null;
	return { branches: branches.map((b) => ({ repo: b.repo, branch: b.branch, prUrl: b.prUrl ?? null })), files, reportAt };
}

type Sortable = { expr: SQL; cast: string; of: (row: ItemRow) => string | number };
const ms = (col: AnyColumn) => sql`date_trunc('milliseconds', ${col})`;
const SORTS: Record<NonNullable<ItemQuery["sort"]>, Sortable> = {
	updated: { expr: ms(item.updatedAt), cast: "timestamptz", of: (r) => r.updatedAt.toISOString() },
	created: { expr: ms(item.createdAt), cast: "timestamptz", of: (r) => r.createdAt.toISOString() },
	priority: { expr: sql`coalesce(${item.priority}, 0)`, cast: "int", of: (r) => r.priority ?? 0 },
	number: { expr: sql`${item.number}`, cast: "int", of: (r) => r.number },
	due: { expr: sql`coalesce(${item.dueOn}, '9999-12-31'::date)`, cast: "date", of: (r) => r.dueOn ?? "9999-12-31" },
	title: { expr: sql`lower(${item.title})`, cast: "text", of: (r) => r.title.toLowerCase() },
};

const inOrNot = <T>(col: SQL | Parameters<typeof eq>[0], slot: { in: T[]; not: T[] }, none?: (value: T) => boolean): SQL | undefined => {
	const parts: (SQL | undefined)[] = [];
	const ins = slot.in.filter((v) => !none?.(v));
	const outs = slot.not.filter((v) => !none?.(v));
	const inNone = slot.in.some((v) => none?.(v));
	const outNone = slot.not.some((v) => none?.(v));
	if (ins.length || inNone) parts.push(or(ins.length ? inArray(col as never, ins as never[]) : undefined, inNone ? isNull(col as never) : undefined));
	if (outs.length) parts.push(or(isNull(col as never), notInArray(col as never, outs as never[])));
	if (outNone) parts.push(isNotNull(col as never));
	return parts.length ? and(...parts) : undefined;
};

/** `label:Bug,lbl_…`: one of its labels has that id or that name, case ignored. */
const hasLabel = (values: string[]) =>
	sql`select 1 from ${itemLabel} join ${label} on ${label.id} = ${itemLabel.labelId} where ${itemLabel.itemId} = ${item.id} and (${inArray(label.id, values)} or ${inArray(sql`lower(${label.name})`, values.map((v) => v.toLowerCase()))})`;

export interface ItemListScope {
	orgId: string;
	/** The projects the caller may open (all of them, or the one asked for). */
	projects: { id: string; key: string | null; name: string }[];
	me: string;
	today?: string;
}

/** A list of items: `q` filter tokens, `group` counts over the whole filter, `sort`/`dir`, `cursor`, `limit`. */
export async function listItems(db: Db, scope: ItemListScope, query: ItemQuery): Promise<ItemList> {
	const f = itemFilter(query.q, scope.me);
	const limit = query.limit ?? 50;
	const sort = SORTS[query.sort ?? "updated"];
	const dir = query.dir ?? (query.sort === "title" || query.sort === "number" || query.sort === "due" ? "asc" : "desc");
	const byKeyOrId = new Map<string, string>();
	for (const p of scope.projects) {
		byKeyOrId.set(p.id, p.id);
		if (p.key) byKeyOrId.set(p.key.toUpperCase(), p.id);
	}
	const projectIds = (values: string[]) => values.map((v) => byKeyOrId.get(v) ?? byKeyOrId.get(v.toUpperCase()) ?? `missing:${v}`);
	const open = scope.projects.map((p) => p.id);
	if (open.length === 0) return { items: [], groups: [], total: 0, nextCursor: null, invalid: f.invalid };
	const today = scope.today ?? new Date().toISOString().slice(0, 10);
	const isNone = (v: string) => v === "none";
	const where = and(
		eq(item.orgId, scope.orgId),
		inArray(item.projectId, open),
		f.is.includes("deleted") ? isNotNull(item.deletedAt) : isNull(item.deletedAt),
		f.is.includes("open") ? sql`${item.derivedStatus} <> 'done'` : undefined,
		f.is.includes("done") ? eq(item.derivedStatus, "done") : undefined,
		inOrNot(item.derivedStatus, f.status),
		inOrNot(item.kind, f.kind as { in: ItemRow["kind"][]; not: ItemRow["kind"][] }),
		inOrNot(sql`coalesce(${item.priority}, 0)`, { in: f.priority.in.map(priorityValue), not: f.priority.not.map(priorityValue) }),
		inOrNot(item.assigneeUserId, f.assignee, isNone),
		inOrNot(item.assigneeAgentId, f.agent, isNone),
		inOrNot(item.projectId, { in: projectIds(f.project.in), not: projectIds(f.project.not) }),
		inOrNot(item.parentId, f.parent, isNone),
		inOrNot(item.milestoneId, f.milestone, isNone),
		f.label.in.length ? sql`exists (${hasLabel(f.label.in)})` : undefined,
		f.label.not.length ? sql`not exists (${hasLabel(f.label.not)})` : undefined,
		f.due.length
			? or(
					...f.due.map((d) =>
						d === "none" ? isNull(item.dueOn) : d === "overdue" ? and(sql`${item.dueOn} < ${today}::date`, sql`${item.derivedStatus} <> 'done'`) : d === "today" ? sql`${item.dueOn} = ${today}::date` : sql`${item.dueOn} between ${today}::date and ${today}::date + 7`,
					),
				)
			: undefined,
		f.text ? or(ilike(item.title, `%${f.text.replace(/[%_\\]/g, (m) => `\\${m}`)}%`), /^\d+$/.test(f.text) ? eq(item.number, Number(f.text)) : undefined) : undefined,
	);
	const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(item).where(where);
	const groups = await groupCounts(db, scope, query.group ?? "none", where);
	const after = decodeCursor(query.cursor);
	const cmp = dir === "asc" ? sql.raw(">") : sql.raw("<");
	const page = after ? and(where, sql`(${sort.expr}, ${item.id}) ${cmp} (${after.sortValue}::${sql.raw(sort.cast)}, ${after.id})`) : where;
	const order = dir === "asc" ? [asc(sort.expr), asc(item.id)] : [desc(sort.expr), desc(item.id)];
	const rows = await db.select().from(item).where(page).orderBy(...order).limit(limit + 1);
	const more = rows.length > limit;
	const shown = rows.slice(0, limit);
	const keys = new Map(scope.projects.map((p) => [p.id, p.key]));
	const last = shown.at(-1);
	return { items: await itemSummaries(db, shown, keys), groups, total, nextCursor: more && last ? encodeCursor(sort.of(last), last.id) : null, invalid: f.invalid };
}

async function groupCounts(db: Db, scope: ItemListScope, by: NonNullable<ItemQuery["group"]>, where: SQL | undefined): Promise<ItemGroup[]> {
	if (by === "none") return [];
	const col = { status: sql`${item.derivedStatus}`, priority: sql`coalesce(${item.priority}, 0)::text`, assignee: sql`${item.assigneeUserId}`, project: sql`${item.projectId}`, kind: sql`${item.kind}` }[by];
	const rows = await db
		.select({ id: sql<string | null>`${col}`, count: sql<number>`count(*)::int` })
		.from(item)
		.where(where)
		.groupBy(col);
	const count = new Map(rows.map((r) => [r.id ?? "none", r.count]));
	if (by === "status") return ITEM_GROUPS.map((g) => ({ id: g.id, label: g.label, count: count.get(g.id) ?? 0 }));
	if (by === "priority") return [...ITEM_PRIORITIES].reverse().map((p) => ({ id: p, label: p[0]!.toUpperCase() + p.slice(1), count: count.get(String(priorityValue(p))) ?? 0 }));
	if (by === "kind") return ["task", "goal", "investigation"].map((k) => ({ id: k, label: k[0]!.toUpperCase() + k.slice(1), count: count.get(k) ?? 0 }));
	if (by === "project") return scope.projects.map((p) => ({ id: p.id, label: p.name, count: count.get(p.id) ?? 0 })).filter((g) => g.count > 0);
	const people = [...count.keys()].filter((k) => k !== "none");
	const names = people.length ? new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people))).map((u) => [u.id, u.name])) : new Map<string, string>();
	return [...count.entries()].map(([id, n]) => ({ id, label: id === "none" ? "Unassigned" : (names.get(id) ?? "Someone"), count: n })).sort((a, b) => b.count - a.count);
}

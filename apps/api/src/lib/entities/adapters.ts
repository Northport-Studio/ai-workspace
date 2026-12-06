/**
 * Storage adapters: kinds that keep a table of their own (projects in `container`, tasks in `task`) shown as
 * entities with components, so `GET /entities` lists them with everything else and no row is copied twice. Their
 * own routes stay the way to change them until their feature becomes a mod (plan 5); an adapter is read-only.
 */
import type { StoredComponent, StoredEntity } from "@yard/shared/contract";
import { runnerOs } from "@yard/shared";
import { entityKindOf } from "@yard/shared/entity";
import { and, desc, eq, ilike, inArray, isNull, lt, or, type SQL } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { container, runner, task, workspace, workspaceRunner } from "../../db/schema/index.ts";
import type { ListInput, Viewer } from "./store.ts";

export interface EntityAdapter {
	kind: string;
	/** The components it can fill: a list that asks for another (`has=Schedule`) skips it. */
	provides: readonly string[];
	list(db: Db, input: ListInput, viewer: Viewer | null): Promise<StoredEntity[]>;
	get(db: Db, workspaceId: string, rawId: string, viewer: Viewer | null): Promise<StoredEntity | null>;
}

const adapters = new Map<string, EntityAdapter>();
export const registerEntityAdapter = (adapter: EntityAdapter): void => void adapters.set(adapter.kind, adapter);
export const entityAdapter = (kind: string): EntityAdapter | undefined => adapters.get(kind);
export const entityAdapters = (): EntityAdapter[] => [...adapters.values()];

/** A component an adapter derives from its row: version 1, seen by whoever may open the entity. */
const derived = (data: unknown, by: string | null, at: Date): StoredComponent => ({ data, version: 1, visibleTo: null, updatedBy: by, updatedAt: at.toISOString() });

function contextOf(kind: string, at: Date): StoredComponent {
	const resolved = entityKindOf(kind);
	return derived({ contextual: resolved?.contextual ?? true, keptAs: [...(resolved?.keptAs ?? ["link"])] }, null, at);
}

/** Whether a row's derived components pass the list's `has`, `where` and `q`. */
function passes(entity: StoredEntity, input: ListInput): boolean {
	if (input.has?.some((type) => !entity.components[type])) return false;
	for (const filter of input.where ?? []) {
		const value = (entity.components[filter.type]?.data as Record<string, unknown> | undefined)?.[filter.field];
		if (Array.isArray(value) ? !value.includes(filter.value) : String(value ?? "") !== filter.value) return false;
	}
	if (input.q?.trim()) {
		const title = (entity.components.Title?.data as { text?: string } | undefined)?.text ?? "";
		if (!title.toLowerCase().includes(input.q.trim().toLowerCase())) return false;
	}
	return true;
}

const qOf = (input: ListInput, column: Parameters<typeof ilike>[0]): SQL | undefined => (input.q?.trim() ? ilike(column, `%${input.q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`) : undefined);

type ContainerRow = typeof container.$inferSelect;
function projectEntity(row: ContainerRow, workspaceId: string): StoredEntity {
	const at = row.updatedAt ?? row.createdAt;
	const state = row.closedAt ? "closed" : row.status === "ready" ? row.agentState : row.status;
	return {
		id: `project:${row.id}`,
		kind: "project",
		workspaceId: workspaceId,
		ownerMod: "core",
		source: "container",
		createdBy: row.createdBy,
		createdAt: row.createdAt.toISOString(),
		components: {
			Title: derived({ text: row.title }, row.createdBy, at),
			Text: derived({ markdown: row.instructions }, row.createdBy, at),
			Status: derived({ state, tone: state === "error" ? "danger" : state === "awaiting_input" ? "warning" : state === "done" ? "success" : "neutral" }, null, at),
			Context: contextOf("project", at),
			Preview: derived({ href: `/projects/${row.slug}`, inPlace: "project" }, null, at),
		},
	};
}

registerEntityAdapter({
	kind: "project",
	provides: ["Title", "Text", "Status", "Context", "Preview"],
	async list(db, input) {
		const conditions = [eq(container.workspaceId, input.workspaceId), isNull(container.deletedAt)];
		if (input.before) conditions.push(lt(container.createdAt, input.before));
		const q = qOf(input, container.title);
		if (q) conditions.push(q);
		const rows = await db
			.select()
			.from(container)
			.where(and(...conditions))
			.orderBy(desc(container.createdAt))
			.limit(input.limit);
		return rows.map((row) => projectEntity(row, input.workspaceId)).filter((e) => passes(e, input));
	},
	async get(db, workspaceId, rawId) {
		const [row] = await db
			.select()
			.from(container)
			.where(and(eq(container.id, rawId), eq(container.workspaceId, workspaceId), isNull(container.deletedAt)));
		return row ? projectEntity(row, workspaceId) : null;
	},
});

type TaskRow = typeof task.$inferSelect;
function taskEntity(row: TaskRow): StoredEntity {
	const at = row.doneAt ?? row.createdAt;
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.title }, row.createdBy, at),
		Status: derived({ state: row.status, label: `T-${row.number}`, tone: row.status === "done" ? "success" : row.status === "dropped" ? "neutral" : "info" }, null, at),
		Context: contextOf("task", at),
		Preview: derived({ href: `/plan?task=${row.id}`, inPlace: null }, null, at),
	};
	if (row.body) components.Text = derived({ markdown: row.body }, row.createdBy, at);
	if (row.assigneeId) components.Assignee = derived({ userIds: [row.assigneeId] }, null, at);
	if (row.dueOn) components.Due = derived({ on: row.dueOn }, null, at);
	return { id: `task:${row.id}`, kind: "task", workspaceId: row.workspaceId, ownerMod: "core", source: "task", createdBy: row.createdBy, createdAt: row.createdAt.toISOString(), components };
}

registerEntityAdapter({
	kind: "task",
	provides: ["Title", "Text", "Status", "Context", "Preview", "Assignee", "Due"],
	async list(db, input) {
		const conditions = [eq(task.workspaceId, input.workspaceId)];
		if (input.before) conditions.push(lt(task.createdAt, input.before));
		const q = qOf(input, task.title);
		if (q) conditions.push(q);
		const rows = await db
			.select()
			.from(task)
			.where(and(...conditions))
			.orderBy(desc(task.createdAt))
			.limit(input.limit);
		return rows.map(taskEntity).filter((e) => passes(e, input));
	},
	async get(db, workspaceId, rawId) {
		const [row] = await db
			.select()
			.from(task)
			.where(and(eq(task.id, rawId), eq(task.workspaceId, workspaceId)));
		return row ? taskEntity(row) : null;
	},
});

type RunnerRow = typeof runner.$inferSelect;
/**
 * A computer (plan 12; a runner in code): what it is called, whose it is, and what it offers (`Capabilities`), so ⌘K
 * finds it and an agent's spec can ask for `os: windows`. The Computers page has its live state; this has what it
 * reported last.
 */
export function computerEntity(row: RunnerRow, workspaceId: string): StoredEntity {
	const at = row.lastSeenAt ?? row.createdAt;
	const caps = row.capabilities;
	const labels = [row.scope === "personal" ? "personal" : row.scope === "official" ? "by-yard" : "org", ...(row.hostingEnabled ? ["hosting"] : []), ...(row.acceptsWorkspaces ? ["workspaces"] : [])];
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.name }, null, at),
		Status: caps ? derived({ state: "ready", label: runnerOs(caps) ?? caps.os, tone: "neutral" }, null, at) : derived({ state: "waiting", label: "Waiting for its first connection", tone: "warning" }, null, at),
		Context: contextOf("computer", at),
		Preview: derived({ href: `/computers?computer=${row.id}`, inPlace: null }, null, at),
	};
	if (caps) components.Capabilities = derived({ os: runnerOs(caps), cpus: caps.cpus, memGb: Math.round(caps.memBytes / 2 ** 30), gpu: caps.gpu, kvm: !!caps.kvm, docker: caps.driver === "docker" || !!caps.docker, labels }, null, at);
	if (row.ownerId) components.Owner = derived({ userId: row.ownerId }, null, at);
	return { id: `computer:${row.id}`, kind: "computer", workspaceId, ownerMod: "core", source: "runner", createdBy: row.ownerId, createdAt: row.createdAt.toISOString(), components };
}

/**
 * The computers a workspace's people see: its organization's, its own and the ones it allows, and the viewer's own
 * laptop; a person's laptop is theirs alone unless they allowed it here.
 */
async function computersOf(db: Db, workspaceId: string, viewer: Viewer | null): Promise<RunnerRow[]> {
	const [ws] = await db.select({ orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) return [];
	const allowed = (await db.select({ id: workspaceRunner.runnerId }).from(workspaceRunner).where(eq(workspaceRunner.workspaceId, workspaceId))).map((r) => r.id);
	const named = [...allowed, ...(ws.runnerId ? [ws.runnerId] : [])];
	const rows = await db
		.select()
		.from(runner)
		.where(or(eq(runner.orgId, ws.orgId), ...(viewer ? [and(eq(runner.scope, "personal"), eq(runner.ownerId, viewer.userId))] : []), ...(named.length ? [inArray(runner.id, named)] : [])))
		.orderBy(desc(runner.createdAt));
	return rows.filter((row) => row.scope !== "personal" || row.ownerId === viewer?.userId || named.includes(row.id));
}

registerEntityAdapter({
	kind: "computer",
	provides: ["Title", "Status", "Context", "Preview", "Capabilities", "Owner"],
	async list(db, input, viewer) {
		const rows = await computersOf(db, input.workspaceId, viewer);
		return rows
			.filter((row) => !input.before || row.createdAt < input.before)
			.map((row) => computerEntity(row, input.workspaceId))
			.filter((e) => passes(e, input))
			.slice(0, input.limit);
	},
	async get(db, workspaceId, rawId, viewer) {
		const row = (await computersOf(db, workspaceId, viewer)).find((r) => r.id === rawId);
		return row ? computerEntity(row, workspaceId) : null;
	},
});

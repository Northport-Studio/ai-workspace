/**
 * Storage adapters: kinds that keep a table of their own (projects in `container`, tasks in `task`, chats in
 * `conversation`, monitors in `flow` and `cron_monitor`, docs in their workspace's document through
 * `search_document`) shown as entities with components, so `GET /entities` lists them with everything else and no row
 * is copied twice. Their own routes stay the way to change them until their feature becomes a mod (plan 5); an
 * adapter is read-only. When their rows change, their code calls `entityChanged` (`systems.ts`) so search and
 * realtime hear it the way they hear a store change.
 */
import type { StoredComponent, StoredEntity } from "@yard/shared/contract";
import { runnerOs } from "@yard/shared";
import { entityKindOf } from "@yard/shared/entity";
import { and, asc, desc, eq, exists, ilike, inArray, isNull, lt, not, like, or, type SQL } from "drizzle-orm";
import { shipState } from "@yard/shared/ui/app/container-status.ts";
import type { Db } from "../../db/client.ts";
import { chat, chatMessage, container, containerRepo, conversation, conversationMember, crewRule, cronMonitor, feedbackEntry, flow, orgMember, repo, runner, searchDocument, task, user, workspace, workspaceAgent, workspaceRunner } from "../../db/schema/index.ts";
import { attachedItems, docTexts, type AttachedItem } from "../attached.ts";
import { conversationDtos } from "../conversations.ts";
import { likeContains } from "../search.ts";
import { workspaceAccess } from "../workspace-scope.ts";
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

/**
 * The adapter of an id (`monitor:flw_…`) and the row's own id; null for an id of the store, which is `<kind>:ent_…`
 * even when an adapter shows that kind too (a `doc` made in the store before docs had an adapter).
 */
export function adaptedId(id: string): { adapter: EntityAdapter; rawId: string } | null {
	const colon = id.indexOf(":");
	if (colon <= 0) return null;
	const adapter = entityAdapter(id.slice(0, colon));
	const rawId = id.slice(colon + 1);
	return adapter && rawId && !rawId.startsWith("ent_") ? { adapter, rawId } : null;
}

/** A component an adapter derives from its row: version 1, seen by whoever may open the entity (or `visibleTo`). */
const derived = (data: unknown, by: string | null, at: Date, visibleTo: string[] | null = null): StoredComponent => ({ data, version: 1, visibleTo, updatedBy: by, updatedAt: at.toISOString() });

function contextOf(kind: string, at: Date): StoredComponent {
	const resolved = entityKindOf(kind);
	return derived({ contextual: resolved?.contextual ?? true, keptAs: [...(resolved?.keptAs ?? ["link"])] }, null, at);
}

/** Whether a row's derived components pass the list's `has`, `where` and `q`. */
function passes(entity: StoredEntity, input: ListInput): boolean {
	if (input.has?.some((type) => !entity.components[type])) return false;
	for (const filter of input.where ?? []) {
		const value = (entity.components[filter.type]?.data as Record<string, unknown> | undefined)?.[filter.field];
		const wanted = filter.anyOf?.length ? filter.anyOf : [filter.value];
		if (!wanted.some((one) => (Array.isArray(value) ? value.includes(one) : String(value ?? "") === one))) return false;
	}
	if (input.q?.trim()) {
		const title = (entity.components.Title?.data as { text?: string } | undefined)?.text ?? "";
		if (!title.toLowerCase().includes(input.q.trim().toLowerCase())) return false;
	}
	if (input.place && !((entity.components.UsedIn?.data as { places?: { key: string }[] } | undefined)?.places ?? []).some((p) => p.key === input.place)) return false;
	return true;
}

const qOf = (input: ListInput, column: Parameters<typeof ilike>[0]): SQL | undefined => (input.q?.trim() ? ilike(column, likeContains(input.q)) : undefined);

type ContainerRow = typeof container.$inferSelect;
type RepoRow = typeof containerRepo.$inferSelect;

/** The repositories of these projects, by project: their pull requests and what is left to push. */
async function reposOf(db: Db, ids: string[]): Promise<Map<string, RepoRow[]>> {
	const out = new Map<string, RepoRow[]>();
	if (!ids.length) return out;
	for (const r of await db.select().from(containerRepo).where(inArray(containerRepo.containerId, ids))) out.set(r.containerId, [...(out.get(r.containerId) ?? []), r]);
	return out;
}

type ReviewState = "plan" | "working" | "question" | "work" | "done";
/**
 * Where a project stands for whoever reviews it. `plan`: a spec waits for Work. `working`: its agent runs (or it is
 * being set up). `question`: the agent waits for an answer, stopped on an error, or stopped before it was done.
 * `work`: done, with work to push, a pull request to open or to merge. `done`: closed, merged, or done with nothing left.
 */
export function reviewState(row: Pick<ContainerRow, "closedAt" | "status" | "agentState" | "unstarted">, repos: readonly Pick<RepoRow, "mode" | "directBranch" | "stats" | "prState" | "prMergeable">[]): ReviewState {
	if (row.closedAt) return "done";
	const ship = shipState(repos.map((r) => ({ mode: r.mode, directBranch: r.directBranch, commits: r.stats?.commits ?? 0, dirty: r.stats?.dirty ?? 0, unpushed: r.stats?.unpushed ?? 0, pushed: r.stats?.pushed ?? false, pr: r.prState ? { state: r.prState, mergeable: r.prMergeable ?? "unknown" } : null })));
	if (row.status === "creating" || row.agentState === "running" || row.agentState === "background") return "working";
	if (row.agentState === "awaiting_input" || row.agentState === "error") return "question";
	if (row.status === "draft" || row.unstarted) return "plan";
	if (row.status === "done") return ship && ship !== "merged" ? "work" : "done";
	return "question";
}

function reviewOf(row: ContainerRow, repos: RepoRow[]): Record<string, unknown> {
	const withPr = repos.find((r) => r.prNumber && r.prUrl);
	const pr = withPr ? { number: withPr.prNumber!, url: withPr.prUrl!, state: withPr.prState ?? "open", additions: withPr.stats?.additions ?? 0, deletions: withPr.stats?.deletions ?? 0, checks: null } : null;
	return {
		state: reviewState(row, repos),
		criteriaDone: row.criteriaDone,
		criteriaTotal: row.criteriaTotal,
		pr,
		...(row.report ? { summary: String(row.report).slice(0, 2000) } : {}),
	};
}

function projectEntity(row: ContainerRow, workspaceId: string, repos: RepoRow[] = []): StoredEntity {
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
			Preview: derived({ href: `/c/${row.slug}`, inPlace: "project" }, null, at),
			Review: derived(reviewOf(row, repos), null, at),
		},
	};
}

registerEntityAdapter({
	kind: "project",
	provides: ["Title", "Text", "Status", "Context", "Preview", "Review"],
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
		const repos = await reposOf(
			db,
			rows.map((r) => r.id),
		);
		return rows.map((row) => projectEntity(row, input.workspaceId, repos.get(row.id))).filter((e) => passes(e, input));
	},
	async get(db, workspaceId, rawId) {
		const [row] = await db
			.select()
			.from(container)
			.where(and(eq(container.id, rawId), eq(container.workspaceId, workspaceId), isNull(container.deletedAt)));
		return row ? projectEntity(row, workspaceId, (await reposOf(db, [row.id])).get(row.id)) : null;
	},
});

type TaskRow = typeof task.$inferSelect;
/** What a task's entity reads besides its row: its doc's text, and what is attached to it as the viewer may open it. */
interface TaskExtras {
	docText?: string;
	attached?: AttachedItem[];
	/** Repository names, by id. */
	repoNames?: Map<string, string>;
}
function taskEntity(row: TaskRow, extras: TaskExtras = {}): StoredEntity {
	const at = row.doneAt ?? row.createdAt;
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.title }, row.createdBy, at),
		Status: derived({ state: row.status, label: `T-${row.number}`, tone: row.status === "done" ? "success" : row.status === "dropped" ? "neutral" : "info" }, null, at),
		Context: contextOf("task", at),
		Preview: derived({ href: `/plan?task=${row.id}`, inPlace: null }, null, at),
	};
	// Once the description is a doc, the doc's text is the task's: search, `yard.query` and agents read the current one.
	const text = row.docId && extras.docText !== undefined ? extras.docText : row.body;
	if (text) components.Text = derived({ markdown: text }, row.createdBy, at);
	if (row.docId) components.Doc = derived({ id: row.docId, href: `/docs/${encodeURIComponent(row.docId)}` }, null, at);
	if (extras.attached?.length) components.Attached = derived({ items: extras.attached }, null, at);
	if (row.repoIds.length) components.Repos = derived({ items: row.repoIds.map((id) => ({ id, name: extras.repoNames?.get(id) ?? id })) }, null, at);
	if (row.area) components.Tags = derived({ tags: [row.area] }, null, at);
	if (row.impact) components.Priority = derived({ level: row.impact }, null, at);
	if (row.assigneeId) components.Assignee = derived({ userIds: [row.assigneeId] }, null, at);
	if (row.dueOn) components.Due = derived({ on: row.dueOn }, null, at);
	if (row.containerId) components.Project = derived({ id: row.containerId }, null, at);
	if (row.agent && (row.agent.agentId || row.agent.ruleId || row.agent.runnerId)) {
		const { agentId, ruleId, model, runnerId } = row.agent;
		components.Agent = derived({ ...(agentId ? { agentId } : {}), ...(ruleId ? { ruleId } : {}), whenFree: !!row.agent.whenFree, ...(model ? { model } : {}), ...(runnerId ? { runnerId } : {}) }, null, at);
	}
	return { id: `task:${row.id}`, kind: "task", workspaceId: row.workspaceId, ownerMod: "core", source: "task", createdBy: row.createdBy, createdAt: row.createdAt.toISOString(), components };
}

/** The doc texts of `rows`, and what is attached to them for a viewer (no viewer, as for search: nothing attached). */
async function taskExtras(db: Db, workspaceId: string, rows: TaskRow[], viewer: Viewer | null): Promise<(row: TaskRow) => TaskExtras> {
	const texts = await docTexts(db, workspaceId, rows.flatMap((row) => row.docId ?? []));
	const attached = viewer ? await attachedItems(db, { workspaceId, userId: viewer.userId }, rows.map((row) => `task:${row.id}`)) : new Map<string, AttachedItem[]>();
	const repoIds = [...new Set(rows.flatMap((row) => row.repoIds))];
	const repoNames = new Map(repoIds.length ? (await db.select({ id: repo.id, slug: repo.slug }).from(repo).where(inArray(repo.id, repoIds))).map((r) => [r.id, r.slug]) : []);
	return (row) => ({ docText: row.docId ? texts.get(row.docId) : undefined, attached: attached.get(`task:${row.id}`), repoNames });
}

registerEntityAdapter({
	kind: "task",
	provides: ["Title", "Text", "Status", "Context", "Preview", "Assignee", "Due", "Tags", "Priority", "Project", "Agent", "Doc", "Attached", "Repos"],
	async list(db, input, viewer) {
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
		const extras = await taskExtras(db, input.workspaceId, rows, viewer);
		return rows.map((row) => taskEntity(row, extras(row))).filter((e) => passes(e, input));
	},
	async get(db, workspaceId, rawId, viewer) {
		const [row] = await db
			.select()
			.from(task)
			.where(and(eq(task.id, rawId), eq(task.workspaceId, workspaceId)));
		return row ? taskEntity(row, (await taskExtras(db, workspaceId, [row], viewer))(row)) : null;
	},
});

type AgentRow = typeof workspaceAgent.$inferSelect;

/**
 * The workspace agents working now, with how many turns each runs: a running chat counts for the agent of its task
 * (a project started from a task handed to one agent), else for the agent that wrote its latest message.
 */
export async function agentsWorking(db: Db, workspaceId: string): Promise<Map<string, number>> {
	const running = await db
		.select({ id: chat.id, containerId: chat.containerId })
		.from(chat)
		.where(and(eq(chat.workspaceId, workspaceId), inArray(chat.status, ["running", "background"])));
	const out = new Map<string, number>();
	if (!running.length) return out;
	const containerIds = [...new Set(running.flatMap((r) => (r.containerId ? [r.containerId] : [])))];
	const byTask = new Map<string, string>();
	if (containerIds.length) for (const t of await db.select({ containerId: task.containerId, agent: task.agent }).from(task).where(inArray(task.containerId, containerIds))) if (t.containerId && t.agent?.agentId) byTask.set(t.containerId, t.agent.agentId);
	const latest = await db
		.selectDistinctOn([chatMessage.chatId], { chatId: chatMessage.chatId, agentId: chatMessage.workspaceAgentId })
		.from(chatMessage)
		.where(and(inArray(chatMessage.chatId, running.map((r) => r.id)), eq(chatMessage.role, "agent"), not(isNull(chatMessage.workspaceAgentId))))
		.orderBy(chatMessage.chatId, desc(chatMessage.seq));
	const lastAgent = new Map(latest.map((m) => [m.chatId, m.agentId]));
	for (const r of running) {
		const agentId = (r.containerId && byTask.get(r.containerId)) || lastAgent.get(r.id);
		if (agentId) out.set(agentId, (out.get(agentId) ?? 0) + 1);
	}
	return out;
}

/**
 * An agent of the workspace's crew: its name, provider and tags, and whether it is working now (`Status.state`
 * `busy` with how many turns, or `free`). Disabled agents are `off`. The crew's rules are `Tags` of the agents they list.
 */
function agentEntity(row: AgentRow, working: number, rules: string[]): StoredEntity {
	const at = new Date(0);
	const state = !row.enabled ? "off" : working > 0 ? "busy" : "free";
	return {
		id: `agent:${row.id}`,
		kind: "agent",
		workspaceId: row.workspaceId,
		ownerMod: "core",
		source: "workspace_agent",
		createdBy: null,
		createdAt: at.toISOString(),
		components: {
			Title: derived({ text: row.name }, null, at),
			Status: derived({ state, label: state === "busy" ? `Working on ${working}` : state === "free" ? "Free" : "Off", tone: state === "busy" ? "info" : state === "free" ? "success" : "neutral" }, null, at),
			Tags: derived({ tags: [row.provider, ...(row.model ? [row.model] : []), ...row.tags, ...rules] }, null, at),
			Context: contextOf("agent", at),
		},
	};
}

type RuleRow = Pick<typeof crewRule.$inferSelect, "id" | "workspaceId" | "name" | "agentIds" | "isDefault">;
/**
 * A rule of the crew, listed with the agents (a task is handed to either): `free` when one of its agents is, `busy`
 * when all are working, `off` when none is on. `Tags` are `rule`, `default` for the workspace's default, and
 * `agent:<id>` for each agent it lists.
 */
function ruleEntity(row: RuleRow, agents: readonly StoredEntity[]): StoredEntity {
	const at = new Date(0);
	const states = row.agentIds.map((id) => (agents.find((a) => a.id === `agent:${id}`)?.components.Status?.data as { state?: string } | undefined)?.state ?? "off");
	const state = states.includes("free") ? "free" : states.includes("busy") ? "busy" : "off";
	return {
		id: `agent:${row.id}`,
		kind: "agent",
		workspaceId: row.workspaceId,
		ownerMod: "core",
		source: "crew_rule",
		createdBy: null,
		createdAt: at.toISOString(),
		components: {
			Title: derived({ text: row.name }, null, at),
			Status: derived({ state, label: state === "busy" ? "All its agents are working" : state === "free" ? "Free" : "Off", tone: state === "busy" ? "info" : state === "free" ? "success" : "neutral" }, null, at),
			Tags: derived({ tags: ["rule", ...(row.isDefault ? ["default"] : []), ...row.agentIds.map((id) => `agent:${id}`)] }, null, at),
			Context: contextOf("agent", at),
		},
	};
}

async function agentEntities(db: Db, workspaceId: string, only?: string): Promise<StoredEntity[]> {
	const rows = await db.select().from(workspaceAgent).where(eq(workspaceAgent.workspaceId, workspaceId)).orderBy(asc(workspaceAgent.position));
	const rules = await db.select({ id: crewRule.id, workspaceId: crewRule.workspaceId, name: crewRule.name, agentIds: crewRule.agentIds, isDefault: crewRule.isDefault }).from(crewRule).where(eq(crewRule.workspaceId, workspaceId)).orderBy(asc(crewRule.position));
	if (!rows.length && !rules.length) return [];
	const working = await agentsWorking(db, workspaceId);
	const agents = rows.map((row) =>
		agentEntity(
			row,
			working.get(row.id) ?? 0,
			rules.filter((r) => r.agentIds.includes(row.id)).map((r) => `rule:${r.id}`),
		),
	);
	const all = [...agents, ...rules.map((r) => ruleEntity(r, agents))];
	return only ? all.filter((e) => e.id === `agent:${only}`) : all;
}

registerEntityAdapter({
	kind: "agent",
	provides: ["Title", "Status", "Tags", "Context"],
	async list(db, input) {
		return (await agentEntities(db, input.workspaceId)).filter((e) => passes(e, input)).slice(0, input.limit);
	},
	async get(db, workspaceId, rawId) {
		return (await agentEntities(db, workspaceId, rawId))[0] ?? null;
	},
});

type RunnerRow = typeof runner.$inferSelect;
/**
 * A computer (plan 12; a runner in code): what it is called, whose it is, and what it offers (`Capabilities`), so ⌘K
 * finds it and an agent's spec can ask for `os: windows`. The Computers page has its live state; this has what it
 * reported last.
 */
export function computerEntity(row: RunnerRow, workspaceId: string, here: "home" | "allowed" | null = null): StoredEntity {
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
	// What it is to this workspace: `home` holds its files and boxes, `allowed` every project may run commands on it ("Runs on").
	if (here) components.Tags = derived({ tags: [here] }, null, at);
	return { id: `computer:${row.id}`, kind: "computer", workspaceId, ownerMod: "core", source: "runner", createdBy: row.ownerId, createdAt: row.createdAt.toISOString(), components };
}

/**
 * The computers a workspace's people see: its organization's, its own and the ones it allows, and the viewer's own
 * laptop; a person's laptop is theirs alone unless they allowed it here.
 */
async function computersOf(db: Db, workspaceId: string, viewer: Viewer | null): Promise<{ row: RunnerRow; here: "home" | "allowed" | null }[]> {
	const [ws] = await db.select({ orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) return [];
	const allowances = await db.select({ id: workspaceRunner.runnerId, containerId: workspaceRunner.containerId }).from(workspaceRunner).where(eq(workspaceRunner.workspaceId, workspaceId));
	const allowed = allowances.map((r) => r.id);
	const everyProject = new Set(allowances.filter((r) => !r.containerId).map((r) => r.id));
	const named = [...allowed, ...(ws.runnerId ? [ws.runnerId] : [])];
	const rows = await db
		.select()
		.from(runner)
		.where(or(eq(runner.orgId, ws.orgId), ...(viewer ? [and(eq(runner.scope, "personal"), eq(runner.ownerId, viewer.userId))] : []), ...(named.length ? [inArray(runner.id, named)] : [])))
		.orderBy(desc(runner.createdAt));
	return rows
		.filter((row) => row.scope !== "personal" || row.ownerId === viewer?.userId || named.includes(row.id))
		.map((row) => ({ row, here: row.id === ws.runnerId ? "home" : everyProject.has(row.id) ? "allowed" : null }));
}

registerEntityAdapter({
	kind: "computer",
	provides: ["Title", "Status", "Context", "Preview", "Capabilities", "Owner", "Tags"],
	async list(db, input, viewer) {
		const rows = await computersOf(db, input.workspaceId, viewer);
		return rows
			.filter(({ row }) => !input.before || row.createdAt < input.before)
			.map(({ row, here }) => computerEntity(row, input.workspaceId, here))
			.filter((e) => passes(e, input))
			.slice(0, input.limit);
	},
	async get(db, workspaceId, rawId, viewer) {
		const found = (await computersOf(db, workspaceId, viewer)).find(({ row }) => row.id === rawId);
		return found ? computerEntity(found.row, workspaceId, found.here) : null;
	},
});

/** A person who may open the workspace, as a ticket's "Works on it" names them: their name, nothing else. */
type PersonRow = { id: string; name: string; createdAt: Date };
function personEntity(row: PersonRow, workspaceId: string): StoredEntity {
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.name }, null, row.createdAt),
		Context: contextOf("person", row.createdAt),
	};
	return { id: `person:${row.id}`, kind: "person", workspaceId, ownerMod: "core", source: "person", createdBy: null, createdAt: row.createdAt.toISOString(), components };
}

/** The people of the workspace's organization who may open it (and are not disabled), by name. Only for someone who may open it too. */
async function peopleOf(db: Db, workspaceId: string, viewer: Viewer | null): Promise<PersonRow[]> {
	if (!viewer || !(await workspaceAccess(db, viewer.userId, workspaceId))) return [];
	const [ws] = await db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) return [];
	const rows = await db
		.select({ id: user.id, name: user.name, createdAt: user.createdAt })
		.from(orgMember)
		.innerJoin(user, and(eq(user.id, orgMember.userId), isNull(user.disabledAt)))
		.where(eq(orgMember.orgId, ws.orgId))
		.orderBy(asc(user.name))
		.limit(500);
	const out: PersonRow[] = [];
	for (const row of rows) if (await workspaceAccess(db, row.id, workspaceId)) out.push(row);
	return out;
}

registerEntityAdapter({
	kind: "person",
	provides: ["Title", "Context"],
	async list(db, input, viewer) {
		const rows = await peopleOf(db, input.workspaceId, viewer);
		return rows
			.filter((row) => !input.before || row.createdAt < input.before)
			.map((row) => personEntity(row, input.workspaceId))
			.filter((e) => passes(e, input))
			.slice(0, input.limit);
	},
	async get(db, workspaceId, rawId, viewer) {
		const found = (await peopleOf(db, workspaceId, viewer)).find((row) => row.id === rawId);
		return found ? personEntity(found, workspaceId) : null;
	},
});

type ConversationRow = typeof conversation.$inferSelect;
const CONVERSATION_WORD = { dm: "Direct message", channel: "Channel", project: "Project chat", item: "Item chat", inbox: "Inbox thread chat" } as const;

/**
 * A chat between people (a direct message, a channel, a project's chat; `conversation`). Only its members see a
 * direct message or a channel, so every component of one is narrowed to them (`visibleTo`), which search keeps too.
 * Its name and unread state are the viewer's: a direct message is called by the other people in it.
 */
async function conversationEntities(db: Db, rows: ConversationRow[], viewer: Viewer | null): Promise<StoredEntity[]> {
	const dtos = await conversationDtos(db, rows, viewer?.userId ?? "");
	return dtos.map((dto, i) => {
		const row = rows[i]!;
		const at = dto.lastMessageAt ? new Date(dto.lastMessageAt) : row.createdAt;
		const visibleTo = row.kind === "project" ? null : dto.members.map((m) => m.id);
		const state = row.archivedAt ? "archived" : viewer && dto.unread > 0 && !dto.muted ? "unread" : "open";
		const components: Record<string, StoredComponent> = {
			Title: derived({ text: dto.name || CONVERSATION_WORD[row.kind] }, row.createdBy, at, visibleTo),
			Status: derived({ state, label: state === "unread" ? `${dto.unread} unread` : CONVERSATION_WORD[row.kind], tone: state === "unread" ? "info" : "neutral" }, null, at, visibleTo),
			Chat: derived({ conversationId: row.id }, null, at, visibleTo),
			Context: { ...contextOf("conversation", at), visibleTo },
			Preview: derived({ href: `/inbox?c=${row.id}`, inPlace: null }, null, at, visibleTo),
		};
		// A project's chat is in its project: Everything's Project filter and `?place=project:…` read it here.
		if (row.containerId) components.UsedIn = derived({ places: [{ key: `project:${row.containerId}`, as: "live", at: row.createdAt.toISOString() }] }, null, row.createdAt, visibleTo);
		return { id: `conversation:${row.id}`, kind: "conversation", workspaceId: row.workspaceId, ownerMod: "core", source: "conversation", createdBy: row.createdBy, createdAt: row.createdAt.toISOString(), components };
	});
}

/** What the viewer may read: their own conversations and the workspace's project chats; with no viewer (a system), all. */
function readableBy(db: Db, viewer: Viewer | null): SQL | undefined {
	if (!viewer) return undefined;
	return or(eq(conversation.kind, "project"), exists(db.select({ one: conversationMember.userId }).from(conversationMember).where(and(eq(conversationMember.conversationId, conversation.id), eq(conversationMember.userId, viewer.userId)))));
}

registerEntityAdapter({
	kind: "conversation",
	provides: ["Title", "Status", "Chat", "Context", "Preview", "UsedIn"],
	async list(db, input, viewer) {
		const conditions = [eq(conversation.workspaceId, input.workspaceId)];
		if (input.before) conditions.push(lt(conversation.createdAt, input.before));
		const readable = readableBy(db, viewer);
		if (readable) conditions.push(readable);
		// A direct message's name is its people's: `q` is matched on the name as the viewer sees it, after.
		const rows = await db
			.select()
			.from(conversation)
			.where(and(...conditions))
			.orderBy(desc(conversation.createdAt))
			.limit(input.q?.trim() || input.place ? Math.max(input.limit, 500) : input.limit);
		return (await conversationEntities(db, rows, viewer)).filter((e) => passes(e, input)).slice(0, input.limit);
	},
	async get(db, workspaceId, rawId, viewer) {
		const readable = readableBy(db, viewer);
		const [row] = await db
			.select()
			.from(conversation)
			.where(and(eq(conversation.id, rawId), eq(conversation.workspaceId, workspaceId), ...(readable ? [readable] : [])));
		return row ? ((await conversationEntities(db, [row], viewer))[0] ?? null) : null;
	},
});

type FlowRow = typeof flow.$inferSelect;
type CronRow = typeof cronMonitor.$inferSelect;
const CRON_TONE: Record<CronRow["status"], "neutral" | "success" | "warning" | "danger"> = { new: "neutral", healthy: "success", late: "warning", stuck: "danger", failed: "danger", paused: "neutral" };

/**
 * A monitor: a flow (`flow`, checks run on a schedule) or a cron monitor (`cron_monitor`, a job that pings). One kind,
 * `monitor`, as the registry and chat context know it; the row's id says which (`flw_…`, `cmon_…`). A draft an agent
 * wrote in a project says `draft` until it is turned on.
 */
function monitorEntity(row: { type: "flow"; row: FlowRow } | { type: "cron"; row: CronRow }): StoredEntity {
	const r = row.row;
	const at = r.updatedAt ?? r.createdAt;
	let status: { state: string; label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" };
	if (!r.liveAt) status = { state: "draft", label: "Draft", tone: "neutral" };
	else if (!r.active) status = { state: "paused", label: "Paused", tone: "neutral" };
	else if (row.type === "cron") status = { state: row.row.status, label: `Cron ${row.row.status}`, tone: CRON_TONE[row.row.status] };
	else status = row.row.alertState.failStreak > 0 || row.row.alertState.alerting ? { state: "failing", label: "Failing", tone: "danger" } : { state: "active", label: "Flow", tone: "info" };
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: r.name || (row.type === "flow" ? "Flow" : "Cron monitor") }, r.createdBy, at),
		Status: derived(status, null, at),
		Context: contextOf("monitor", at),
		Preview: derived({ href: `/monitors/${row.type === "flow" ? "flows" : "cron"}/${r.id}`, inPlace: "monitor" }, null, at),
	};
	if (r.schedule) components.Schedule = derived({ cron: r.schedule, timezone: r.timezone, paused: !r.active }, null, at);
	if (r.createdBy) components.Owner = derived({ userId: r.createdBy }, null, at);
	return { id: `monitor:${r.id}`, kind: "monitor", workspaceId: r.workspaceId, ownerMod: "core", source: row.type === "flow" ? "flow" : "cron_monitor", createdBy: r.createdBy, createdAt: r.createdAt.toISOString(), components };
}

registerEntityAdapter({
	kind: "monitor",
	provides: ["Title", "Status", "Context", "Preview", "Schedule", "Owner"],
	async list(db, input) {
		const flows = [eq(flow.workspaceId, input.workspaceId)];
		const crons = [eq(cronMonitor.workspaceId, input.workspaceId)];
		if (input.before) {
			flows.push(lt(flow.createdAt, input.before));
			crons.push(lt(cronMonitor.createdAt, input.before));
		}
		const qf = qOf(input, flow.name);
		const qc = qOf(input, cronMonitor.name);
		if (qf) flows.push(qf);
		if (qc) crons.push(qc);
		const [f, c] = await Promise.all([
			db
				.select()
				.from(flow)
				.where(and(...flows))
				.orderBy(desc(flow.createdAt))
				.limit(input.limit),
			db
				.select()
				.from(cronMonitor)
				.where(and(...crons))
				.orderBy(desc(cronMonitor.createdAt))
				.limit(input.limit),
		]);
		return [...f.map((row) => monitorEntity({ type: "flow", row })), ...c.map((row) => monitorEntity({ type: "cron", row }))]
			.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
			.filter((e) => passes(e, input))
			.slice(0, input.limit);
	},
	async get(db, workspaceId, rawId) {
		if (rawId.startsWith("flw_")) {
			const [row] = await db
				.select()
				.from(flow)
				.where(and(eq(flow.id, rawId), eq(flow.workspaceId, workspaceId)));
			return row ? monitorEntity({ type: "flow", row }) : null;
		}
		const [row] = await db
			.select()
			.from(cronMonitor)
			.where(and(eq(cronMonitor.id, rawId), eq(cronMonitor.workspaceId, workspaceId)));
		return row ? monitorEntity({ type: "cron", row }) : null;
	},
});

/**
 * A doc. Docs live in their workspace's document (Yjs, on the runner); what the API keeps of each is its search row,
 * written once its writing pauses (`doc-links.ts`) and dropped when it is deleted. That row is what this adapter
 * reads: the title and, for one doc, its text. A `doc` made in the entity store (`doc:ent_…`) is the store's.
 */
type DocRow = Pick<typeof searchDocument.$inferSelect, "entityKey" | "workspaceId" | "title" | "updatedAt"> & { body?: string | null };
function docEntity(row: DocRow): StoredEntity {
	const id = row.entityKey.slice("doc:".length);
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.title || "Untitled" }, null, row.updatedAt),
		Context: contextOf("doc", row.updatedAt),
		Preview: derived({ href: `/docs/${encodeURIComponent(id)}`, inPlace: "doc" }, null, row.updatedAt),
	};
	if (row.body) components.Text = derived({ markdown: row.body }, null, row.updatedAt);
	return { id: row.entityKey, kind: "doc", workspaceId: row.workspaceId, ownerMod: "core", source: "doc", createdBy: null, createdAt: row.updatedAt.toISOString(), components };
}

const docRows = (workspaceId: string) => [eq(searchDocument.workspaceId, workspaceId), eq(searchDocument.kind, "doc"), not(like(searchDocument.entityKey, "doc:ent\\_%"))];

registerEntityAdapter({
	kind: "doc",
	// A list leaves out the text (a doc can be 200 KB); `GET /entities/doc:<id>` has it.
	provides: ["Title", "Context", "Preview"],
	async list(db, input) {
		const conditions = docRows(input.workspaceId);
		if (input.before) conditions.push(lt(searchDocument.updatedAt, input.before));
		const q = qOf(input, searchDocument.title);
		if (q) conditions.push(q);
		const rows = await db
			.select({ entityKey: searchDocument.entityKey, workspaceId: searchDocument.workspaceId, title: searchDocument.title, updatedAt: searchDocument.updatedAt })
			.from(searchDocument)
			.where(and(...conditions))
			.orderBy(desc(searchDocument.updatedAt))
			.limit(input.limit);
		return rows.map(docEntity).filter((e) => passes(e, input));
	},
	async get(db, workspaceId, rawId) {
		const [row] = await db
			.select()
			.from(searchDocument)
			.where(and(...docRows(workspaceId), eq(searchDocument.entityKey, `doc:${rawId}`)));
		return row ? docEntity(row) : null;
	},
});

type FeedbackRow = typeof feedbackEntry.$inferSelect;
const FEEDBACK_STATUS: Record<FeedbackRow["status"], { label: string; tone: "neutral" | "info" | "success" | "warning" }> = {
	new: { label: "New", tone: "info" },
	seen: { label: "Seen", tone: "neutral" },
	in_progress: { label: "In progress", tone: "warning" },
	done: { label: "Done", tone: "success" },
};

/**
 * An entry of the workspace's feedback inbox (`feedback_entry`), as its sidebar peek lists it and a ticket attaches
 * it. Archived entries are left out of a list; `GET /entities/feedback:<id>` still has one.
 */
function feedbackEntity(row: FeedbackRow): StoredEntity {
	const at = row.statusAt ?? row.createdAt;
	const status = FEEDBACK_STATUS[row.status];
	const state = row.archivedAt ? "archived" : row.status;
	const components: Record<string, StoredComponent> = {
		Title: derived({ text: row.title || "Untitled" }, null, row.createdAt),
		Text: derived({ markdown: row.body }, null, row.createdAt),
		Status: derived({ state, label: row.archivedAt ? "Archived" : status.label, tone: row.archivedAt ? "neutral" : status.tone }, row.statusById, at),
		Tags: derived({ tags: [row.kind] }, null, row.createdAt),
		Context: contextOf("feedback", at),
		Preview: derived({ href: `/feedback?entry=${row.id}`, inPlace: null }, null, at),
	};
	return { id: `feedback:${row.id}`, kind: "feedback", workspaceId: row.workspaceId, ownerMod: "core", source: "feedback", createdBy: null, createdAt: row.createdAt.toISOString(), components };
}

registerEntityAdapter({
	kind: "feedback",
	provides: ["Title", "Text", "Status", "Tags", "Context", "Preview"],
	async list(db, input) {
		const conditions = [eq(feedbackEntry.workspaceId, input.workspaceId), isNull(feedbackEntry.archivedAt)];
		if (input.before) conditions.push(lt(feedbackEntry.createdAt, input.before));
		const q = qOf(input, feedbackEntry.title);
		if (q) conditions.push(q);
		const filtered = !!input.where?.length || !!input.has?.length;
		const rows = await db
			.select()
			.from(feedbackEntry)
			.where(and(...conditions))
			.orderBy(desc(feedbackEntry.createdAt))
			.limit(filtered ? Math.max(input.limit, 500) : input.limit);
		return rows.map(feedbackEntity).filter((e) => passes(e, input)).slice(0, input.limit);
	},
	async get(db, workspaceId, rawId) {
		const [row] = await db.select().from(feedbackEntry).where(and(eq(feedbackEntry.id, rawId), eq(feedbackEntry.workspaceId, workspaceId)));
		return row ? feedbackEntity(row) : null;
	},
});

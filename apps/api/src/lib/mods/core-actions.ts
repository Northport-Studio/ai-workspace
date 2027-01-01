/**
 * Yard's own actions on tasks and projects, for mods: `core.task.create|set|start|attach|detach` and
 * `core.project.create|approve|reply`. One registry, reached the way a mod's actions are: a view or frame (the
 * run route, with the caller mod named), a mod's `call` step, and `yard mod run` in a box. Each one that writes runs
 * only with an approval (a person's yes), so an agent asks first; whoever runs it acts with their own rights.
 *
 * A mod reaches one only when it lists it under `needs` and an org admin allowed that (`withGrant`): the check is
 * the caller's, done before the action runs.
 */
import { RequestError } from "@yard/shared";
import { CONTEXT_LIMIT, ContextEntity, CreateContainerBody, EntityKeyString, CreateTaskBody, TaskAgent, UpdateTaskBody, type AgentChoice } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { GUARDED_CORE_ACTIONS } from "@yard/shared/mod";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { container, repo, task, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { attachedItems, attachThings, detachThing, docTexts } from "../attached.ts";
import { createTask, taskDtos, taskRef, updateTask, type TaskRow } from "../plan.ts";
import { activeMods, type ModPlace } from "./catalog.ts";

/** What a core action needs of the server. Projects and chats are only there where the API runs in full. */
export type CoreDeps = Pick<AppDeps, "db" | "broker"> & Partial<Pick<AppDeps, "containers" | "chats" | "agents">>;

export interface CoreContext {
	deps: CoreDeps;
	place: ModPlace;
	/** The person it runs for: their rights, their agent account. */
	by: string;
}

export interface CoreAction {
	label: string;
	write: boolean;
	args: z.ZodType<Record<string, unknown>>;
	run(ctx: CoreContext, args: Record<string, unknown>): Promise<unknown>;
}

export const isCoreAction = (name: string): boolean => name.startsWith("core.");

const Ref = z.string().trim().min(1).max(80);
const Choice = z.object({ agentId: z.string().max(64).optional(), ruleId: z.string().max(64).optional() });

async function person(ctx: CoreContext): Promise<{ id: string; name: string; email: string }> {
	if (ctx.by.startsWith("mod:") || ctx.by.startsWith("agent:")) throw new RequestError(409, "needs_person", "This runs as a person: turn the mod on as someone, or run it yourself.");
	const [row] = await ctx.deps.db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, ctx.by));
	if (!row) throw new RequestError(404, "user_not_found", "The person this runs for is gone.");
	return row;
}

function need<K extends "containers" | "chats" | "agents">(ctx: CoreContext, key: K): NonNullable<CoreDeps[K]> {
	const dep = ctx.deps[key];
	if (!dep) throw new RequestError(503, "unavailable", "Projects cannot be started from here.");
	return dep as NonNullable<CoreDeps[K]>;
}

/** A task by its id (`task:…` or the row's), or its number (`T-12`, `12`), in the workspace. */
async function taskOf(ctx: CoreContext, ref: string): Promise<TaskRow> {
	const { db } = ctx.deps;
	const raw = ref.replace(/^task:/, "");
	const number = raw.match(/^(?:T-)?(\d+)$/i)?.[1];
	const where = number ? eq(task.number, Number(number)) : eq(task.id, raw);
	const [row] = await db
		.select()
		.from(task)
		.where(and(eq(task.workspaceId, ctx.place.workspaceId), where));
	if (!row) throw new RequestError(404, "task_not_found", `No task ${ref} in this workspace.`);
	return row;
}

async function projectOf(ctx: CoreContext, ref: string) {
	const raw = ref.replace(/^project:/, "");
	const [row] = await ctx.deps.db
		.select()
		.from(container)
		.where(and(eq(container.workspaceId, ctx.place.workspaceId), eq(container.id, raw)));
	if (!row || row.deletedAt) throw new RequestError(404, "project_not_found", `No project ${ref} in this workspace.`);
	if (row.closedAt) throw new RequestError(409, "container_closed", "This project is closed.");
	return row;
}

async function workspaceRow(ctx: CoreContext) {
	const [row] = await ctx.deps.db.select().from(workspace).where(eq(workspace.id, ctx.place.workspaceId));
	if (!row) throw new RequestError(404, "workspace_not_found", "No such workspace.");
	return row;
}

const changed = (ctx: CoreContext, row: TaskRow) => ctx.deps.broker.publish(`ws:${row.workspaceId}`, "plan.changed", { cycleId: row.cycleId ?? undefined, taskId: row.id });
const taskDto = async (ctx: CoreContext, row: TaskRow) => (await taskDtos(ctx.deps.db, [row]))[0]!;

/**
 * Sends the first message of a project, or a reply: in the person's own chat of it, with the agent or rule asked for
 * (the workspace's defaults otherwise). An unstarted project starts with it.
 */
async function sendToProject(ctx: CoreContext, ctr: typeof container.$inferSelect, text: string, choice: AgentChoice): Promise<void> {
	const containers = need(ctx, "containers");
	const chats = need(ctx, "chats");
	const agents = need(ctx, "agents");
	const sender = await person(ctx);
	const chatRow = await chats.ensure(ctr.workspaceId, ctr.id, sender.id);
	const mode = containers.modeFor(ctr, await chats.lastAgentMode(chatRow));
	await agents.resolve(sender.id, choice, await agents.defaultsFor(await workspaceRow(ctx), ctr));
	if (ctr.unstarted) await containers.begin(ctr, sender);
	await chats.send(chatRow, sender, { ...choice, text }, mode);
}

/**
 * What a ticket's or a message's markdown gives as context, the way the chat composer gives it: each file and image
 * it attaches, and each doc, project, block or repo it references (`[[kind:target]](label)`), once, in the order
 * written. A reference the project cannot take is left out (it stays in the text).
 */
export function contextOfMarkdown(markdown: string, repoIdOfSlug?: (slug: string) => string | undefined): ContextEntity[] {
	const seen = new Set<string>();
	const out: ContextEntity[] = [];
	for (const ref of referencesOfMarkdown(markdown, { repoIdOfSlug })) {
		const parsed = ContextEntity.safeParse(ref);
		if (!parsed.success || seen.has(entityKey(ref))) continue;
		seen.add(entityKey(ref));
		out.push(parsed.data);
		if (out.length === CONTEXT_LIMIT) break;
	}
	return out;
}

/** The repositories of the workspace's org by directory name, which references write. */
async function repoIds(ctx: CoreContext, orgId: string, markdown: string): Promise<Map<string, string>> {
	if (!/\[\[(?:repo|code|branch|issue|pr):/.test(markdown)) return new Map();
	const rows = await ctx.deps.db.select({ id: repo.id, slug: repo.slug }).from(repo).where(eq(repo.orgId, orgId));
	return new Map(rows.map((r) => [r.slug, r.id]));
}

/**
 * A project made unstarted, then started with its first message (the way a project asked from the page is). What
 * `context` (markdown) attaches and references is given to it as context, so a ticket's files reach the agent.
 */
async function newProject(ctx: CoreContext, input: { title: string; text: string; context?: string; flow: "spec" | "direct"; choice: AgentChoice; runnerId?: string }): Promise<typeof container.$inferSelect> {
	const containers = need(ctx, "containers");
	const creator = await person(ctx);
	const ws = await workspaceRow(ctx);
	const markdown = input.context ?? "";
	const slugs = await repoIds(ctx, ws.orgId, markdown);
	const context = contextOfMarkdown(markdown, (slug) => slugs.get(slug));
	const body = CreateContainerBody.parse({ instructions: "", title: input.title.slice(0, 80) || "New project", start: false, flow: input.flow, blockIds: [], repos: [], attachments: [], ...(context.length ? { context } : {}), ...(input.runnerId ? { runnerId: input.runnerId } : {}) });
	const made = await containers.create(ws, creator, body);
	await sendToProject(ctx, made, input.text, input.choice);
	return made;
}

const choiceOf = (args: { agentId?: string; ruleId?: string }, fallback?: TaskAgent | null): AgentChoice => {
	if (args.agentId) return { agentId: args.agentId };
	if (args.ruleId) return { ruleId: args.ruleId };
	// The ticket's "Works on it": the agent with the model picked for it.
	const model = fallback?.model ? { model: fallback.model } : {};
	if (fallback?.agentId) return { agentId: fallback.agentId, ...model };
	if (fallback?.ruleId) return { ruleId: fallback.ruleId, ...model };
	return model;
};

const TaskStart = z.object({ task: Ref, flow: z.enum(["spec", "direct"]).optional() }).extend(Choice.shape);
/** What to attach: things as the composer and the `@` picker give them (`EntityRef`), or their keys (`doc:d_…`) as a frame holds them. */
const TaskAttach = z.object({ task: Ref, items: z.array(z.union([EntityKeyString, ContextEntity])).min(1).max(CONTEXT_LIMIT) });
/** What to detach: the thing as attached (`EntityRef`) or its key (`feedback:fb_…`), as the `Attached` list names it. */
const TaskDetach = z.object({ task: Ref, ref: z.union([EntityKeyString, ContextEntity]) });

export const CORE_ACTIONS: Record<string, CoreAction> = {
	"core.task.create": {
		label: "Add a task",
		write: true,
		args: CreateTaskBody as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const body = CreateTaskBody.parse(args);
			const row = await createTask(ctx.deps.db, ctx.place.workspaceId, (await person(ctx)).id, body, ctx.deps.broker);
			changed(ctx, row);
			return taskDto(ctx, row);
		},
	},
	"core.task.set": {
		label: "Change a task",
		write: true,
		args: UpdateTaskBody.extend({ task: Ref }) as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const { task: ref, ...fields } = UpdateTaskBody.extend({ task: Ref }).parse(args);
			const row = await taskOf(ctx, ref);
			const next = await updateTask(ctx.deps.db, row, (await person(ctx)).id, fields, ctx.deps.broker);
			changed(ctx, next);
			return taskDto(ctx, next);
		},
	},
	"core.task.start": {
		label: "Start a task",
		write: true,
		args: TaskStart as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = TaskStart.parse(args);
			const row = await taskOf(ctx, input.task);
			if (row.containerId) throw new RequestError(409, "task_started", `${taskRef(row.number)} is already being worked on.`);
			// Once the description is a doc, the doc's text is what is worked on; what is attached reaches the agent through the task.
			const body = (row.docId ? (await docTexts(ctx.deps.db, row.workspaceId, [row.docId])).get(row.docId) : undefined) ?? row.body ?? "";
			const text = [`Work on [[task:${row.id}]](${taskRef(row.number)} ${row.title})`, body].filter(Boolean).join("\n\n");
			// The ticket's "Runs on": the project runs its commands on that machine.
			const made = await newProject(ctx, { title: row.title, text, context: body, flow: input.flow ?? row.agent?.flow ?? "direct", choice: choiceOf(input, row.agent), ...(row.agent?.runnerId ? { runnerId: row.agent.runnerId } : {}) });
			const next = await updateTask(ctx.deps.db, row, ctx.by, { containerId: made.id, status: row.status === "todo" ? "doing" : row.status }, ctx.deps.broker);
			changed(ctx, next);
			return { task: await taskDto(ctx, next), project: { id: made.id, slug: made.slug } };
		},
	},
	"core.task.attach": {
		label: "Attach context to a task",
		write: true,
		args: TaskAttach as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = TaskAttach.parse(args);
			const row = await taskOf(ctx, input.task);
			const at = { workspaceId: row.workspaceId, userId: (await person(ctx)).id };
			await attachThings(ctx.deps.db, ctx.deps.broker, at, `task:${row.id}`, input.items.map((item) => (typeof item === "string" ? item : entityKey(item))));
			changed(ctx, row);
			return { items: (await attachedItems(ctx.deps.db, at, [`task:${row.id}`])).get(`task:${row.id}`) ?? [] };
		},
	},
	"core.task.detach": {
		label: "Remove context from a task",
		write: true,
		args: TaskDetach as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = TaskDetach.parse(args);
			const row = await taskOf(ctx, input.task);
			const at = { workspaceId: row.workspaceId, userId: (await person(ctx)).id };
			const thing = typeof input.ref === "string" ? input.ref : entityKey(input.ref);
			if (!(await detachThing(ctx.deps.db, ctx.deps.broker, at, `task:${row.id}`, thing))) throw new RequestError(404, "not_attached", "That is not attached to this task.");
			changed(ctx, row);
			return { items: (await attachedItems(ctx.deps.db, at, [`task:${row.id}`])).get(`task:${row.id}`) ?? [] };
		},
	},
	"core.project.create": {
		label: "Start a project",
		write: true,
		args: z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(20_000), flow: z.enum(["spec", "direct"]).default("direct") }).extend(Choice.shape) as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(20_000), flow: z.enum(["spec", "direct"]).default("direct") }).extend(Choice.shape).parse(args);
			const made = await newProject(ctx, { title: input.title, text: input.text, context: input.text, flow: input.flow, choice: choiceOf(input) });
			return { id: made.id, slug: made.slug };
		},
	},
	"core.project.approve": {
		label: "Approve the plan",
		write: true,
		args: z.object({ project: Ref }).extend(Choice.shape) as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = z.object({ project: Ref }).extend(Choice.shape).parse(args);
			const ctr = await projectOf(ctx, input.project);
			const next = await need(ctx, "containers").start(ctr, await person(ctx), choiceOf(input));
			return { id: next.id, status: next.status, agentState: next.agentState };
		},
	},
	"core.project.reply": {
		label: "Answer the agent",
		write: true,
		args: z.object({ project: Ref, text: z.string().trim().min(1).max(20_000) }).extend(Choice.shape) as unknown as z.ZodType<Record<string, unknown>>,
		async run(ctx, args) {
			const input = z.object({ project: Ref, text: z.string().trim().min(1).max(20_000) }).extend(Choice.shape).parse(args);
			const ctr = await projectOf(ctx, input.project);
			await sendToProject(ctx, ctr, input.text, choiceOf(input));
			return { id: ctr.id };
		},
	},
};

export function coreAction(name: string): CoreAction {
	const def = CORE_ACTIONS[name];
	if (!def) throw new RequestError(404, "action_not_found", `No action "${name}" is on here`);
	return def;
}

/**
 * Whether a mod may call a core action: the guarded ones (tasks, projects) only when it lists them under `needs` and
 * an org admin allowed it (`activeMods` hands out only what was allowed). Throws 403 otherwise.
 */
export async function checkCoreCaller(deps: Pick<AppDeps, "db">, place: ModPlace, caller: string, action: string): Promise<void> {
	if (caller === "core" || !GUARDED_CORE_ACTIONS.some((prefix) => action.startsWith(prefix))) return;
	const entry = (await activeMods(deps.db, place)).find((m) => m.id === caller);
	if (!entry) throw new RequestError(403, "mod_off", `${caller} is not on here.`);
	if (!entry.checked.manifest?.needs.includes(action)) throw new RequestError(403, "needs_missing", `${caller} does not have ${action}: it must list it under needs, and an org admin allow it.`);
}

/** Runs a core action for a person; one that writes needs their approval (checked by the caller of this). */
export async function runCoreAction(ctx: CoreContext, name: string, args: Record<string, unknown>): Promise<unknown> {
	const def = coreAction(name);
	const parsed = def.args.safeParse(args);
	if (!parsed.success) throw new RequestError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
	return def.run(ctx, args);
}

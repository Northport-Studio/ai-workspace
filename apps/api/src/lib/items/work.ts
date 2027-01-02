/**
 * Start work (sub-plan W 3.3, W4): the one path that starts an agent on an item. A manual move (W3) never does.
 *
 * - Start now: the item's container is started with the container code (`Containers.start`, or its first spec turn
 *   when the plan comes first); an item with no container yet gets one made (`Containers.create`), which the item
 *   adopts and owns from then on (`owns_fields`: its person fields are no longer copied from the container).
 * - Queue: an `item_queue` entry waits for another item to be done, for the next free slot, or for an account's
 *   usage limit; the leader's dispatcher (`dispatchQueue`) starts it. This replaces the tickets mod's `whenFree`
 *   dispatch.
 * - Plan first: the spec turn runs, the item waits for approval (`plan_state: waiting_approval`, Needs you), and
 *   Approve starts the work; Request changes runs the spec turn again with the note.
 * - Stop, hand over: through the container too, so the old `/v1/containers` routes and these stay one behaviour.
 */
import { RequestError } from "@yard/shared";
import { CreateContainerBody, type QueueEntry, type StartWork, type WorkResult } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { agentUsageLimit, item, itemQueue, machine, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { publishProject } from "../realtime.ts";
import { refreshItemStatus } from "./status.ts";
import { projectKeys } from "./query.ts";
import { resolveItem } from "./resolve.ts";
import type { ItemRow } from "./write.ts";

export type WorkDeps = Pick<AppDeps, "db" | "broker" | "containers" | "chats">;

const TURN_ENDS_MS = 5_000;
type Actor = { id: string; name: string; email: string };
type QueueRow = typeof itemQueue.$inferSelect;

const notOpen = () => new RequestError(409, "item_closed", "The item is done, dropped or in the trash: reopen it first.");

/** The queue entry as the contract has it. */
export async function queueEntryDto(deps: Pick<AppDeps, "db">, row: QueueRow): Promise<QueueEntry> {
	const [i] = await deps.db.select({ projectId: item.projectId, number: item.number }).from(item).where(eq(item.id, row.itemId));
	const key = i ? itemKey((await projectKeys(deps.db, [i.projectId])).get(i.projectId) ?? null, i.number) : "";
	return {
		id: row.id,
		itemId: row.itemId,
		itemKey: key,
		projectId: row.projectId,
		agentAccountId: row.agentAccountId,
		workspaceAgentId: row.workspaceAgentId,
		planFirst: row.planFirst,
		mode: row.mode,
		runOnMachineId: row.runOnMachineId,
		afterItemId: row.afterItemId,
		heldUntil: row.heldUntil?.toISOString() ?? null,
		position: row.position,
		requestedBy: row.requestedBy,
		state: row.state,
		createdAt: row.createdAt.toISOString(),
	};
}

/** A project's pending queue, in order. */
export async function projectQueue(deps: Pick<AppDeps, "db">, projectId: string): Promise<QueueEntry[]> {
	const rows = await deps.db.select().from(itemQueue).where(and(eq(itemQueue.projectId, projectId), eq(itemQueue.state, "pending"))).orderBy(asc(itemQueue.position), asc(itemQueue.createdAt));
	return Promise.all(rows.map((r) => queueEntryDto(deps, r)));
}

const queueChanged = (deps: Pick<AppDeps, "broker">, projectId: string) => publishProject(deps.broker, projectId, "queue.changed", { projectId });

/** When an account's usage limit lets it run again; null when it is not held. */
async function heldUntil(deps: Pick<AppDeps, "db">, accountId: string | null | undefined, now: Date): Promise<Date | null> {
	if (!accountId) return null;
	const [limit] = await deps.db.select({ resetsAt: agentUsageLimit.resetsAt }).from(agentUsageLimit).where(eq(agentUsageLimit.key, accountId));
	if (!limit) return null;
	// No reset time given: try again in a while (a person may press Resume meanwhile).
	return limit.resetsAt && limit.resetsAt > now ? limit.resetsAt : new Date(now.getTime() + 15 * 60_000);
}

/** The machine to run on, when it is one the item's org may use. */
async function checkMachine(deps: Pick<AppDeps, "db">, orgId: string, machineId: string | null | undefined): Promise<string | null> {
	if (!machineId) return null;
	const [m] = await deps.db.select({ id: machine.id, scope: machine.scope, orgId: machine.orgId }).from(machine).where(eq(machine.id, machineId));
	if (!m || (m.scope !== "official" && m.orgId !== orgId)) throw new RequestError(404, "machine_not_found");
	return m.id;
}

/** Adds the item to its project's queue (one pending entry per item: a second start updates it). */
export async function enqueue(deps: WorkDeps, row: ItemRow, actor: Actor, body: StartWork, opts: { held?: Date | null } = {}): Promise<QueueRow> {
	const { db } = deps;
	let afterItemId: string | null = null;
	if (body.queue && body.queue !== "next_free") {
		const after = await resolveItem(db, row.orgId, body.queue.after, row.projectId);
		if (!after) throw new RequestError(404, "item_not_found", "There is no item to wait for by that key.");
		if (after.id === row.id) throw new RequestError(400, "invalid_queue", "An item cannot wait for itself.");
		afterItemId = after.id;
	}
	const runOnMachineId = await checkMachine(deps, row.orgId, body.runOn);
	const [{ last } = { last: null }] = await db.select({ last: max(itemQueue.position) }).from(itemQueue).where(and(eq(itemQueue.projectId, row.projectId), eq(itemQueue.state, "pending")));
	const values = {
		agentAccountId: body.agentAccountId ?? null,
		workspaceAgentId: body.workspaceAgentId ?? null,
		planFirst: body.planFirst,
		mode: body.mode,
		runOnMachineId,
		afterItemId,
		heldUntil: opts.held ?? null,
		requestedBy: actor.id,
	};
	const [pending] = await db.select().from(itemQueue).where(and(eq(itemQueue.itemId, row.id), eq(itemQueue.state, "pending")));
	const [entry] = pending
		? await db.update(itemQueue).set(values).where(eq(itemQueue.id, pending.id)).returning()
		: await db
				.insert(itemQueue)
				.values({ ...values, itemId: row.id, orgId: row.orgId, projectId: row.projectId, position: (last ?? -1) + 1 })
				.returning();
	queueChanged(deps, row.projectId);
	await refreshItemStatus(deps, row.id);
	return entry!;
}

/** Whether the item's agent is at work now (its container's chats run a spec or work turn). */
const agentBusy = (deps: WorkDeps, row: ItemRow) => !!row.containerId && deps.chats.busy(row.containerId, ["implement", "spec-draft"]);

/**
 * Starts work on the item now, as `actor`. Reuses the container start code: an existing container is started (or its
 * spec turn sent, plan first); an item without one gets a container made, adopted by the item.
 */
export async function startNow(deps: WorkDeps, row: ItemRow, actor: Actor, body: StartWork, entryId: string | null = null): Promise<WorkResult> {
	const { db, containers, chats } = deps;
	if (row.deletedAt || row.statusOverride === "done" || row.statusOverride === "dropped") throw notOpen();
	if (agentBusy(deps, row)) throw new RequestError(409, "agent_busy", "The agent is already working. Stop it first.");
	const choice = { ...(body.agentAccountId ? { accountId: body.agentAccountId } : {}), ...(body.workspaceAgentId ? { agentId: body.workspaceAgentId } : {}) };
	const remoteMachineId = await checkMachine(deps, row.orgId, body.runOn);
	let containerId = row.containerId;
	let outcome: WorkResult["outcome"] = body.planFirst ? "planning" : "started";

	if (!containerId) {
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.projectId));
		if (!ws) throw new RequestError(404, "workspace_not_found");
		const instructions = [row.body ?? row.instructions ?? "", ""].join("").trim() || row.title;
		// The container's own start: the spec turn (plan first), or the work at once (direct).
		const made = await containers.create(ws, actor, CreateContainerBody.parse({ instructions, title: row.title.slice(0, 80), start: true, flow: body.planFirst ? "spec" : "direct", repos: (row.repoIds ?? []).map((repoId) => ({ repoId, mode: "worktree" })), ...choice }), { itemId: row.id });
		containerId = made.id;
	} else {
		const c = await containers.byId(containerId);
		if (!c || c.deletedAt || c.closedAt) throw notOpen();
		if (body.planFirst && c.flow === "spec" && (c.status === "draft" || c.unstarted) && row.planState !== "approved") {
			// The plan first: the spec turn, in the starter's own chat; Approve starts the work.
			const chatRow = await chats.ensure(c.workspaceId, c.id, actor.id);
			await containers.begin(c, actor);
			await chats.send(chatRow, actor, { text: "", ...choice }, "spec-draft");
		} else {
			await containers.start(c, actor, choice);
			outcome = "started";
		}
	}

	const now = new Date();
	// Starting hands the status back to the agents (`startedByPerson`): their events move it again.
	await db
		.update(item)
		.set({ statusSetBy: null, agentEventAt: now, startedBy: actor.id, planState: outcome === "planning" ? "drafting" : row.planState === "none" ? "none" : "approved", ...(remoteMachineId ? { remoteMachineId } : {}) })
		.where(eq(item.id, row.id));
	if (entryId) await db.update(itemQueue).set({ state: "started" }).where(eq(itemQueue.id, entryId));
	const [pending] = await db.select({ id: itemQueue.id }).from(itemQueue).where(and(eq(itemQueue.itemId, row.id), eq(itemQueue.state, "pending")));
	if (pending) await db.update(itemQueue).set({ state: "started" }).where(eq(itemQueue.id, pending.id));
	if (entryId || pending) queueChanged(deps, row.projectId);
	await refreshItemStatus(deps, row.id);
	return { itemId: row.id, outcome, containerId, queueEntry: null };
}

/** Start work: now, or into the queue (asked for, or the account is out of usage). */
export async function startWork(deps: WorkDeps, row: ItemRow, actor: Actor, body: StartWork): Promise<WorkResult> {
	if (row.deletedAt || row.statusOverride === "done" || row.statusOverride === "dropped") throw notOpen();
	const held = await heldUntil(deps, body.agentAccountId, new Date());
	if (body.queue || held || agentBusy(deps, row)) {
		const entry = await enqueue(deps, row, actor, body, { held });
		return { itemId: row.id, outcome: "queued", containerId: row.containerId, queueEntry: await queueEntryDto(deps, entry) };
	}
	return startNow(deps, row, actor, body);
}

/** Stops the item's agent (its container's turns) and takes it out of the queue. */
export async function stopWork(deps: WorkDeps, row: ItemRow): Promise<WorkResult> {
	const cancelled = await deps.db.update(itemQueue).set({ state: "cancelled" }).where(and(eq(itemQueue.itemId, row.id), eq(itemQueue.state, "pending"))).returning({ id: itemQueue.id });
	if (cancelled.length) queueChanged(deps, row.projectId);
	if (row.containerId) {
		const c = await deps.containers.byId(row.containerId);
		if (c) await deps.containers.stop(c);
	}
	if (row.planState === "drafting") await deps.db.update(item).set({ planState: "none" }).where(eq(item.id, row.id));
	await refreshItemStatus(deps, row.id);
	return { itemId: row.id, outcome: "stopped", containerId: row.containerId, queueEntry: null };
}

/** Hands the item to another agent: what runs stops, and a new work turn starts with the note as its first words. */
export async function handTo(deps: WorkDeps, row: ItemRow, actor: Actor, body: { agentAccountId?: string | null; workspaceAgentId?: string | null; note?: string }): Promise<WorkResult> {
	if (!row.containerId) throw new RequestError(409, "not_started", "Nothing has been worked on yet: start work instead.");
	const c = await deps.containers.byId(row.containerId);
	if (!c || c.deletedAt || c.closedAt) throw notOpen();
	const stopped = await deps.containers.stop(c);
	const choice = { ...(body.agentAccountId ? { accountId: body.agentAccountId } : {}), ...(body.workspaceAgentId ? { agentId: body.workspaceAgentId } : {}) };
	const text = [`${actor.name} handed this work over to you. Read the chat so far and carry on from where it stands.`, body.note?.trim()].filter(Boolean).join("\n\n");
	await deps.containers.start((await deps.containers.byId(stopped.id)) ?? stopped, actor, { ...choice, text });
	await deps.db.update(item).set({ statusSetBy: null, agentEventAt: new Date(), startedBy: actor.id }).where(eq(item.id, row.id));
	await refreshItemStatus(deps, row.id);
	return { itemId: row.id, outcome: "started", containerId: row.containerId, queueEntry: null };
}

/** Approves the plan: the work starts on the spec as it stands. */
export async function approvePlan(deps: WorkDeps, row: ItemRow, actor: Actor, note?: string): Promise<WorkResult> {
	if (!row.containerId || (row.planState !== "waiting_approval" && row.planState !== "drafting")) throw new RequestError(409, "no_plan", "There is no plan waiting for approval.");
	const c = await deps.containers.byId(row.containerId);
	if (!c || c.deletedAt || c.closedAt) throw notOpen();
	// The plan shows as waiting a moment before the turn that wrote it lets go of the chat.
	for (const until = Date.now() + TURN_ENDS_MS; row.planState === "waiting_approval" && Date.now() < until && deps.chats.busy(c.id, ["spec-draft"]); ) await new Promise((resolve) => setTimeout(resolve, 100));
	await deps.db.update(item).set({ planState: "approved", approvedBy: actor.id }).where(eq(item.id, row.id));
	try {
		await deps.containers.start(c, actor, note?.trim() ? { text: note.trim() } : {});
	} catch (err) {
		// Not started (the computer is offline, no account): the plan still waits, so it can be approved again.
		await deps.db.update(item).set({ planState: row.planState, approvedBy: row.approvedBy }).where(and(eq(item.id, row.id), eq(item.planState, "approved")));
		throw err;
	}
	await deps.db.update(item).set({ statusSetBy: null, agentEventAt: new Date(), startedBy: actor.id }).where(eq(item.id, row.id));
	await refreshItemStatus(deps, row.id);
	return { itemId: row.id, outcome: "started", containerId: row.containerId, queueEntry: null };
}

/** Asks for changes to the plan: the spec turn runs again with the note. */
export async function requestPlanChanges(deps: WorkDeps, row: ItemRow, actor: Actor, note: string): Promise<WorkResult> {
	if (!row.containerId || row.planState !== "waiting_approval") throw new RequestError(409, "no_plan", "There is no plan waiting for approval.");
	const c = await deps.containers.byId(row.containerId);
	if (!c || c.deletedAt || c.closedAt) throw notOpen();
	if (deps.chats.busy(c.id, ["implement", "spec-draft"])) throw new RequestError(409, "agent_busy", "The agent is already working. Stop it first.");
	const chatRow = await deps.chats.ensure(c.workspaceId, c.id, actor.id);
	await deps.chats.send(chatRow, actor, { text: note }, "spec-draft");
	await deps.db.update(item).set({ planState: "drafting" }).where(eq(item.id, row.id));
	await refreshItemStatus(deps, row.id);
	return { itemId: row.id, outcome: "planning", containerId: row.containerId, queueEntry: null };
}

/** Takes a pending entry out of the queue. */
export async function cancelEntry(deps: WorkDeps, entry: QueueRow): Promise<void> {
	await deps.db.update(itemQueue).set({ state: "cancelled" }).where(and(eq(itemQueue.id, entry.id), eq(itemQueue.state, "pending")));
	queueChanged(deps, entry.projectId);
	await refreshItemStatus(deps, entry.itemId);
}

/** Puts a project's pending entries in the order of `ids`; the others keep their order after them. */
export async function reorderQueue(deps: WorkDeps, projectId: string, ids: string[]): Promise<QueueEntry[]> {
	const rows = await deps.db.select().from(itemQueue).where(and(eq(itemQueue.projectId, projectId), eq(itemQueue.state, "pending"))).orderBy(asc(itemQueue.position), asc(itemQueue.createdAt));
	const known = new Set(rows.map((r) => r.id));
	const unknown = ids.filter((id) => !known.has(id));
	if (unknown.length) throw new RequestError(404, "queue_entry_not_found");
	const order = [...ids, ...rows.map((r) => r.id).filter((id) => !ids.includes(id))];
	await deps.db.transaction(async (tx) => {
		for (const [i, id] of order.entries()) await tx.update(itemQueue).set({ position: i }).where(eq(itemQueue.id, id));
	});
	queueChanged(deps, projectId);
	return projectQueue(deps, projectId);
}

/**
 * The dispatcher (leader, on a timer): starts pending entries that may run now, in each project's order. An entry
 * waits while the item it is after is not done, while its account is out of usage, or while the item's agent is busy.
 * One that fails to start is held for a while and tried again; it never blocks the entries after it.
 */
export async function dispatchQueue(deps: WorkDeps, now = new Date()): Promise<number> {
	const { db } = deps;
	const rows = await db
		.select()
		.from(itemQueue)
		.where(and(eq(itemQueue.state, "pending"), sql`(${itemQueue.heldUntil} is null or ${itemQueue.heldUntil} <= ${now.toISOString()})`))
		.orderBy(asc(itemQueue.projectId), asc(itemQueue.position), asc(itemQueue.createdAt))
		.limit(200);
	const afterIds = rows.map((r) => r.afterItemId).filter((id): id is string => !!id);
	const after = afterIds.length ? await db.select({ id: item.id, derived: item.derivedStatus }).from(item).where(inArray(item.id, afterIds)) : [];
	const done = new Set(after.filter((a) => a.derived === "done").map((a) => a.id));
	let started = 0;
	for (const entry of rows) {
		if (entry.afterItemId && !done.has(entry.afterItemId)) continue;
		const held = await heldUntil(deps, entry.agentAccountId, now);
		if (held) {
			await db.update(itemQueue).set({ heldUntil: held }).where(eq(itemQueue.id, entry.id));
			continue;
		}
		const [row] = await db.select().from(item).where(eq(item.id, entry.itemId));
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, entry.requestedBy));
		if (!row || !actor || row.deletedAt || row.statusOverride === "done" || row.statusOverride === "dropped") {
			await cancelEntry(deps, entry);
			continue;
		}
		if (agentBusy(deps, row)) continue;
		try {
			await startNow(deps, row, actor, { agentAccountId: entry.agentAccountId, workspaceAgentId: entry.workspaceAgentId, planFirst: entry.planFirst, mode: entry.mode, runOn: entry.runOnMachineId }, entry.id);
			started++;
		} catch (err) {
			console.error(JSON.stringify({ tag: "item_queue_start_failed", entryId: entry.id, itemId: entry.itemId, error: String(err instanceof Error ? err.message : err) }));
			await db.update(itemQueue).set({ heldUntil: new Date(now.getTime() + 5 * 60_000) }).where(eq(itemQueue.id, entry.id));
		}
	}
	return started;
}


import { describe, expect, test } from "bun:test";
import { deriveItemStatus, ITEM_STATUSES, ITEM_STATUS_REASONS, type ItemAgentState, type ItemQueueEntry, type ItemStatus, type ItemStatusInput, type TaskStatus } from "./status.ts";
import type { ItemLifecycle } from "../normalize/lifecycle.ts";

const AGENT_STATES: (ItemAgentState | null)[] = [null, "idle", "running", "awaiting_input", "error", "background", "queued"];
const TASK_STATUSES: (TaskStatus | null)[] = [null, "todo", "doing", "review", "done", "dropped"];
const QUEUES: { name: string; entries: ItemQueueEntry[] }[] = [
	{ name: "empty", entries: [] },
	{ name: "one", entries: [{ heldBy: null }] },
	{ name: "held", entries: [{ heldBy: "acct:week" }, { heldBy: null }] },
];
const LIFECYCLES: { name: string; life: Partial<ItemLifecycle> | null }[] = [
	{ name: "none", life: null },
	{ name: "started", life: { startedAt: "2026-01-01T00:00:00Z" } },
	{ name: "ready", life: { startedAt: "2026-01-01T00:00:00Z", readyAt: "2026-01-02T00:00:00Z" } },
	{ name: "merged", life: { readyAt: "2026-01-02T00:00:00Z", mergedAt: "2026-01-03T00:00:00Z" } },
	{ name: "closed", life: { closedAt: "2026-01-03T00:00:00Z" } },
	{ name: "dropped", life: { droppedAt: "2026-01-03T00:00:00Z" } },
];

/** The rules of W 3.1 / D 3.3 as a table: the first row whose test holds gives the status. */
function expected(agent: ItemAgentState | null, task: TaskStatus | null, queue: ItemQueueEntry[], life: Partial<ItemLifecycle> | null): ItemStatus {
	const rows: [boolean, ItemStatus][] = [
		[Boolean(life?.mergedAt || life?.closedAt || life?.droppedAt) || task === "done" || task === "dropped", "done"],
		[agent === "awaiting_input" || agent === "error", "needs_you"],
		[agent === "running" || agent === "background", "agents_working"],
		[agent === "queued" || queue.length > 0, "queued"],
		[Boolean(life?.readyAt) || task === "review", "needs_you"],
		[true, "planned"],
	];
	return rows.find(([holds]) => holds)![1];
}

describe("deriveItemStatus: agent_state × task.status × chat_queue × lifecycle", () => {
	for (const agent of AGENT_STATES)
		for (const task of TASK_STATUSES)
			for (const q of QUEUES)
				for (const l of LIFECYCLES) {
					const want = expected(agent, task, q.entries, l.life);
					test(`agent=${agent} task=${task} queue=${q.name} lifecycle=${l.name} → ${want}`, () => {
						const got = deriveItemStatus({ agentState: agent, taskStatus: task, lifecycle: l.life }, q.entries, []);
						expect(got.status).toBe(want);
						expect(ITEM_STATUSES).toContain(got.status);
						expect(ITEM_STATUS_REASONS).toContain(got.reason);
					});
				}
});

describe("deriveItemStatus: named cases", () => {
	const cases: [string, ItemStatusInput, ItemQueueEntry[], { state: "running" | "awaiting_input" | "queued" | "done" }[], ItemStatus, string][] = [
		["a new task nobody started", { taskStatus: "todo" }, [], [], "planned", "not_started"],
		["an unstarted container", { containerStatus: "draft", unstarted: true }, [], [], "planned", "not_started"],
		["an idle draft container", { containerStatus: "draft", agentState: "idle" }, [], [], "planned", "idle"],
		["a person moved it to planned", { statusOverride: "planned" }, [], [], "planned", "planned"],
		["a person's planned does not hide a running agent", { statusOverride: "planned", agentState: "running" }, [], [], "agents_working", "running"],
		["a finished container waits for review", { containerStatus: "done", agentState: "idle" }, [], [], "needs_you", "review"],
		["ready to merge", { containerStatus: "done", lifecycle: { readyAt: "t" } }, [], [], "needs_you", "ready_to_merge"],
		["stored review", { status: "review" }, [], [], "needs_you", "review"],
		["review, then the agent works again", { status: "review", agentState: "running" }, [], [], "agents_working", "running"],
		["review, then a follow-up is queued", { status: "review" }, [{}], [], "queued", "queued"],
		["a queue entry held by a limit", {}, [{ heldBy: "lim" }], [], "queued", "held"],
		["a plan waits for approval", { planState: "waiting_approval" }, [], [], "needs_you", "plan_approval"],
		["an open conflict", { agentState: "idle", openConflicts: 2 }, [], [], "needs_you", "conflict"],
		["a live run with a stale idle agent state", { agentState: "idle" }, [], [{ state: "running" }], "agents_working", "run_active"],
		["a run waiting for input", {}, [], [{ state: "awaiting_input" }], "needs_you", "awaiting_input"],
		["only finished runs", { containerStatus: "ready" }, [], [{ state: "done" }], "planned", "idle"],
		["a person marked it done while the agent errored", { statusOverride: "done", agentState: "error" }, [], [], "done", "marked_done"],
		["a person dropped it", { statusOverride: "dropped", agentState: "running" }, [{}], [], "done", "marked_dropped"],
		["stored done", { status: "done" }, [], [], "done", "marked_done"],
		["merged", { lifecycle: { mergedAt: "t" } }, [], [], "done", "merged"],
		["closed container", { containerStatus: "done", lifecycle: { closedAt: "t" } }, [], [], "done", "closed"],
		["task dropped", { taskStatus: "dropped" }, [], [], "done", "task_dropped"],
	];
	for (const [name, item, queue, runs, status, reason] of cases) {
		test(name, () => expect(deriveItemStatus(item, queue, runs)).toEqual({ status, reason } as never));
	}
});

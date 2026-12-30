/**
 * The item status every list groups by (sub-plan D 3.3, DM5; rules in sub-plan W 3.1): Needs you, Agents working,
 * Queued, Planned, Done. Derived, never stored by hand: a pure function of the item's own fields, its chats' queue
 * entries and its runs, so the API (DM13), realtime and the web app agree. It reads both the item's fields and the
 * legacy container/task fields they were backfilled from, so it is right before and after the item merge (DM11).
 *
 * Precedence, first that holds wins:
 * 1. Done: a person marked it done or dropped, it is merged, closed or dropped, or its task is done or dropped.
 * 2. Needs you: the agent waits for an answer or failed, a plan waits for approval, or a conflict is open.
 * 3. Agents working: the agent is running or has background work, or a run is live.
 * 4. Queued: a queue entry waits (including one held by a usage limit).
 * 5. Needs you: the work waits for review (status `review`, task `review`, a finished container, ready to merge).
 * 6. Planned: anything else (a person's `planned`, not started, idle).
 * An active agent beats a stale review state (the item went back to work); a person's Done beats everything.
 */
import type { ItemLifecycle } from "../normalize/lifecycle.ts";

export const ITEM_STATUSES = ["needs_you", "agents_working", "queued", "planned", "done"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const ITEM_STATUS_REASONS = [
	"marked_done",
	"marked_dropped",
	"merged",
	"closed",
	"dropped",
	"task_done",
	"task_dropped",
	"awaiting_input",
	"error",
	"plan_approval",
	"conflict",
	"running",
	"background",
	"run_active",
	"queued",
	"held",
	"review",
	"ready_to_merge",
	"planned",
	"not_started",
	"idle",
] as const;
/** Why the item has its status: what the row's badge and the Needs you line say. */
export type ItemStatusReason = (typeof ITEM_STATUS_REASONS)[number];

/** `item.agent_state` (W 3.1), a superset of `container.agent_state`. */
export type ItemAgentState = "idle" | "running" | "awaiting_input" | "error" | "background" | "queued";
/** `item.status` as stored (W 3.1): set by people or by agent events. */
export type ItemStoredStatus = "planned" | "queued" | "working" | "review" | "done" | "dropped";
/** `item.status_override` (D 3.2): null means derived. */
export type ItemStatusOverride = "done" | "dropped" | "planned";
/** Legacy `container.status`. */
export type ContainerStatus = "creating" | "draft" | "ready" | "done";
/** Legacy `task.status`. */
export type TaskStatus = "todo" | "doing" | "review" | "done" | "dropped";
export type PlanState = "none" | "drafting" | "waiting_approval" | "approved";

/** What `deriveItemStatus` reads of an item. Every field is optional so a legacy row or a partial event can be passed. */
export interface ItemStatusInput {
	agentState?: ItemAgentState | null;
	status?: ItemStoredStatus | null;
	statusOverride?: ItemStatusOverride | null;
	containerStatus?: ContainerStatus | null;
	taskStatus?: TaskStatus | null;
	lifecycle?: Partial<ItemLifecycle> | null;
	planState?: PlanState | null;
	/** Open file or merge conflicts on its checkouts. */
	openConflicts?: number | null;
	/** Created without starting: no agent turn has run yet (`container.unstarted`). */
	unstarted?: boolean | null;
}

/** A `chat_queue` entry of one of the item's chats. */
export interface ItemQueueEntry {
	/** The usage limit holding it, if any. */
	heldBy?: string | null;
}

export type RunState = "queued" | "starting" | "running" | "background" | "awaiting_input" | "done" | "failed" | "cancelled";
/** A run (agent turn) of the item. Only live ones count. */
export interface ItemRun {
	state: RunState;
}

export interface DerivedItemStatus {
	status: ItemStatus;
	reason: ItemStatusReason;
}

const LIVE_RUN: ReadonlySet<RunState> = new Set(["starting", "running", "background"]);

export function deriveItemStatus(item: ItemStatusInput, chatQueue: readonly ItemQueueEntry[] = [], runs: readonly ItemRun[] = []): DerivedItemStatus {
	const life = item.lifecycle ?? {};
	const done = (reason: ItemStatusReason): DerivedItemStatus => ({ status: "done", reason });

	// 1. Done.
	if (item.statusOverride === "done") return done("marked_done");
	if (item.statusOverride === "dropped") return done("marked_dropped");
	if (life.droppedAt) return done("dropped");
	if (life.mergedAt) return done("merged");
	if (life.closedAt) return done("closed");
	if (item.status === "done") return done("marked_done");
	if (item.status === "dropped") return done("marked_dropped");
	if (item.taskStatus === "done") return done("task_done");
	if (item.taskStatus === "dropped") return done("task_dropped");

	// 2. Needs you, hard: the agent stopped for a person.
	const agent = item.agentState ?? "idle";
	if (agent === "awaiting_input" || runs.some((r) => r.state === "awaiting_input")) return { status: "needs_you", reason: "awaiting_input" };
	if (agent === "error") return { status: "needs_you", reason: "error" };
	if (item.planState === "waiting_approval") return { status: "needs_you", reason: "plan_approval" };
	if ((item.openConflicts ?? 0) > 0) return { status: "needs_you", reason: "conflict" };

	// 3. Agents working.
	if (agent === "running") return { status: "agents_working", reason: "running" };
	if (agent === "background") return { status: "agents_working", reason: "background" };
	if (runs.some((r) => LIVE_RUN.has(r.state))) return { status: "agents_working", reason: "run_active" };

	// 4. Queued.
	if (chatQueue.length > 0) return { status: "queued", reason: chatQueue.some((q) => q.heldBy) ? "held" : "queued" };
	if (agent === "queued" || runs.some((r) => r.state === "queued")) return { status: "queued", reason: "queued" };

	// 5. Needs you, soft: finished work waits for review or a merge.
	if (life.readyAt) return { status: "needs_you", reason: "ready_to_merge" };
	if (item.status === "review" || item.taskStatus === "review" || item.containerStatus === "done") return { status: "needs_you", reason: "review" };

	// 6. Planned.
	if (item.statusOverride === "planned" || item.status === "planned") return { status: "planned", reason: "planned" };
	if (item.unstarted || (!item.containerStatus && !life.startedAt && (item.taskStatus === "todo" || item.taskStatus == null))) {
		return { status: "planned", reason: "not_started" };
	}
	return { status: "planned", reason: "idle" };
}

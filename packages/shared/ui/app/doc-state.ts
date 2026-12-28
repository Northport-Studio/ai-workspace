/**
 * A work doc's state: the one word every view shows for a project (the doc page, the sidebar, Home, the board, the
 * phone). It is derived, never set by a person: agents and Yard move it by what they do (a turn, a question, the
 * merge queue, a pull request). The rules follow the state legend of the product-direction prototype:
 *
 * - New: written, not started (a draft, or a stopped project that has done nothing yet).
 * - Working: an agent is at it (also while it writes the spec or works in the background).
 * - Waiting for approval: the agent asked something, or its progress file says it is blocked on a person.
 * - Ready to merge: the work is done and nothing holds it.
 * - Merging: Yard's merge queue has it.
 * - Done: merged.
 * - Conflict: the branch does not merge cleanly (a pull request in conflict, or the queue resolving it).
 * - Failed: the agent or its setup failed, or the queue gave up on it.
 * - Stalled: it should be running, but no agent event came for `STALL_MS`.
 */
import { containerStatusInfo, shipState, worktreePrs, type ContainerAgentState, type ContainerShipRepo, type ContainerStatus, type ContainerStatusCriteria, type ContainerStatusPr } from "./container-status.ts";

export const DOC_STATES = ["new", "working", "waiting", "ready", "merging", "done", "conflict", "failed", "stalled"] as const;
export type DocState = (typeof DOC_STATES)[number];

/** How long a running agent may stay silent before its doc reads Stalled. */
export const STALL_MS = 10 * 60 * 1000;

export type DocStateTone = "neutral" | "info" | "warn" | "ok" | "danger";

/** The word, tone and legend line of each state, as the chip and the legend show them. */
export const DOC_STATE_INFO: Record<DocState, { label: string; tone: DocStateTone; legend: string; problem: boolean; needsPerson: boolean }> = {
	new: { label: "New", tone: "neutral", legend: "Written, not started yet.", problem: false, needsPerson: false },
	working: { label: "Working", tone: "info", legend: "An agent is at it.", problem: false, needsPerson: false },
	waiting: { label: "Waiting for approval", tone: "warn", legend: "The agent asks you something, or waits for your yes.", problem: false, needsPerson: true },
	ready: { label: "Ready to merge", tone: "ok", legend: "Done and checked: try it, review it, merge it.", problem: false, needsPerson: true },
	merging: { label: "Merging", tone: "info", legend: "Yard is merging it.", problem: false, needsPerson: false },
	done: { label: "Done", tone: "ok", legend: "Merged. The doc keeps its report.", problem: false, needsPerson: false },
	conflict: { label: "Conflict", tone: "danger", legend: "It clashes with main: resolve it, or ask the agent to.", problem: true, needsPerson: true },
	failed: { label: "Failed", tone: "danger", legend: "The agent or a check failed: retry or ask it to fix.", problem: true, needsPerson: true },
	stalled: { label: "Stalled", tone: "warn", legend: "Running, but nothing happened for 10 minutes.", problem: true, needsPerson: true },
};

/** The merge-queue item states, as `merge_queue_item.state` stores them. */
export type DocMergeState = "queued" | "preparing" | "resolving" | "waiting" | "checks" | "merging" | "merged" | "failed" | "removed";

export interface DocStateInput {
	status: ContainerStatus;
	agentState: ContainerAgentState;
	/** Setup failed or still at work: read as the status reads it. */
	settingUp?: boolean;
	criteria?: ContainerStatusCriteria | null;
	/** The project's repositories, for where its branches and pull requests stand. */
	repos?: readonly (ContainerShipRepo & { pr?: (ContainerShipRepo["pr"] & ContainerStatusPr) | null })[] | null;
	/** The project's latest merge-queue item, if it has one. */
	mergeItem?: { state: DocMergeState } | null;
	/** The agent's progress file says it is blocked. */
	progressBlocked?: boolean;
	/** When the agent last sent an event (ISO time or epoch ms); null when unknown. */
	lastEventAt?: string | number | null;
	/** Now, in epoch ms (passed in so the function stays pure). */
	now: number;
}

const time = (at: string | number): number => (typeof at === "number" ? at : Date.parse(at));

export function docState(input: DocStateInput): DocState {
	const { status, agentState, repos, mergeItem } = input;
	const ship = repos ? shipState(repos) : null;
	const info = containerStatusInfo(status, { settingUp: !!input.settingUp, agentState, criteria: input.criteria ?? null, ship, prs: worktreePrs(repos ?? null) });

	// The merge queue speaks first while it holds the doc: it is Yard at work, whatever the agent last said.
	if (mergeItem) {
		if (mergeItem.state === "merged") return "done";
		if (mergeItem.state === "resolving") return "conflict";
		if (mergeItem.state === "failed") return ship === "conflicts" ? "conflict" : "failed";
		if (mergeItem.state !== "removed") return "merging";
	}
	if (info.kind === "merged" || ship === "merged") return "done";
	// At any stage: a finished doc whose agent asked something waits all the same (as `projectGroup` reads it).
	if (info.kind === "needs_input" || agentState === "awaiting_input") return "waiting";
	if (info.kind === "setup_failed" || info.kind === "error") return "failed";
	if (info.kind === "working" || info.kind === "background" || info.kind === "creating") {
		const last = input.lastEventAt == null ? null : time(input.lastEventAt);
		if (agentState === "running" && last !== null && Number.isFinite(last) && input.now - last >= STALL_MS) return "stalled";
		if (input.progressBlocked) return "waiting";
		return "working";
	}
	if (info.kind === "done" || info.kind === "done_open") return ship === "conflicts" ? "conflict" : "ready";
	if (input.progressBlocked) return "waiting";
	// A draft, or a project a person stopped: nothing runs, and it starts again when someone presses Work.
	return "new";
}

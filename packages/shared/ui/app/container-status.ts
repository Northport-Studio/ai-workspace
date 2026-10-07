export type ContainerStatus = "creating" | "draft" | "ready" | "done";
export type ContainerAgentState = "idle" | "running" | "awaiting_input" | "error" | "background";

export interface ContainerStatusInfo {
	/** Which case this is, for what a caller styles or words differently per case. */
	kind: "needs_input" | "setup_failed" | "error" | "stopped" | "creating" | "draft" | "working" | "background" | "done" | "done_open";
	label: string;
	tone: "accent" | "amber" | "green" | "red" | "muted";
	/** Position in Explore → Draft → Working → Done (0–3). */
	stageIndex: number;
}

/** A project's spec criteria: ticked of total, and whether someone accepted it with some still open ("Accept as is"). */
export interface ContainerStatusCriteria {
	done: number;
	total: number;
	accepted?: boolean;
}

/** How many criteria a done project still has open that nobody accepted: 0 when it is fully ticked, has none, or was accepted. */
export function openCriteriaCount(criteria: ContainerStatusCriteria | null | undefined): number {
	if (!criteria || criteria.accepted) return 0;
	return Math.max(0, criteria.total - criteria.done);
}

/** An open criterion as the messages name it: its text, and the reason it was left open (`Open: …`) when there is one. */
export interface CriterionRef {
	text: string;
	reason?: string | null;
}

/** Ticked of total and how many are open, in the words every surface uses: `10/11 · 1 open`. */
export function criteriaLabel(criteria: { done: number; total: number }): string {
	const open = Math.max(0, criteria.total - criteria.done);
	return `${Math.min(criteria.done, criteria.total)}/${criteria.total} · ${open} open`;
}

/**
 * The open criteria in a sentence, for chat messages and pull requests: `1 of 11 criteria still open: “X” (why)`.
 * Names the first `max` of `open`, then "and N more". Empty when nothing is open.
 */
export function criteriaSentence(criteria: { done: number; total: number }, open: CriterionRef[], max = 3): string {
	const count = Math.max(0, criteria.total - criteria.done);
	if (count === 0) return "";
	const listed = open.slice(0, max).map((item) => `“${item.text}”${item.reason ? ` (${item.reason})` : ""}`);
	const head = `${count} of ${criteria.total} ${criteria.total === 1 ? "criterion" : "criteria"} still open`;
	if (!listed.length) return head;
	return `${head}: ${listed.join("; ")}${count > listed.length ? `, and ${count - listed.length} more` : ""}`;
}

const STAGE: Record<ContainerStatus, number> = { creating: 0, draft: 1, ready: 2, done: 3 };

/**
 * Label, tone and stage for a project, from its stage and what its agent is doing. The one place the labels live:
 * the sidebar row, the toolbar, the canvas card and Settings → Projects all read it, so they agree with the chat.
 * An in-progress label (WRITING SPEC, WORKING) is only given while a turn can still move: a turn that failed reads
 * ERROR, one that stopped short reads STOPPED. `direct`: the project skips the spec, so while it is created it is being set up.
 * A done project whose agent is at work again reads WORKING (it stays at the Done stage, which it falls back to).
 * A done project with spec criteria still unticked never reads plain DONE: it reads `N/M · K OPEN` (ticked of total,
 * and how many are open; amber) until they are ticked or someone accepts it as it is. Without criteria (no spec), or
 * once they are all ticked or accepted, it reads DONE. A project whose agent left work running in the box
 * (a test run, a dev server) reads WORKING · IN BACKGROUND at the Working and Done stages until the agent picks it up.
 */
export function containerStatusInfo(status: ContainerStatus, options: { direct?: boolean; agentState: ContainerAgentState; criteria?: ContainerStatusCriteria | null }): ContainerStatusInfo {
	const { direct = false, agentState, criteria } = options;
	const stageIndex = STAGE[status];
	if (agentState === "background" && (status === "ready" || status === "done")) return { kind: "background", label: "WORKING · IN BACKGROUND", tone: "accent", stageIndex };
	if (status === "done") {
		if (agentState === "running") return { kind: "working", label: "WORKING", tone: "accent", stageIndex };
		const open = openCriteriaCount(criteria);
		return open > 0 ? { kind: "done_open", label: `${criteria!.done}/${criteria!.total} · ${open} OPEN`, tone: "amber", stageIndex } : { kind: "done", label: "DONE", tone: "green", stageIndex };
	}
	if (agentState === "awaiting_input") return { kind: "needs_input", label: "NEEDS INPUT", tone: "amber", stageIndex };
	if (status === "creating") {
		if (agentState === "error") return { kind: "setup_failed", label: "SETUP FAILED", tone: "red", stageIndex };
		return { kind: "creating", label: direct ? "SETTING UP" : "WRITING SPEC", tone: "accent", stageIndex };
	}
	// A draft whose agent failed stays DRAFT: the stage is right and the spec pane says what went wrong.
	if (status === "draft") return { kind: "draft", label: "DRAFT", tone: "amber", stageIndex };
	if (agentState === "error") return { kind: "error", label: "ERROR", tone: "red", stageIndex };
	if (agentState === "idle") return { kind: "stopped", label: "STOPPED", tone: "muted", stageIndex };
	return { kind: "working", label: "WORKING", tone: "accent", stageIndex };
}

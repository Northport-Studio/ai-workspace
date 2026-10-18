export type ContainerStatus = "creating" | "draft" | "ready" | "done";
export type ContainerAgentState = "idle" | "running" | "awaiting_input" | "error" | "background";

export interface ContainerStatusInfo {
	/** Which case this is, for what a caller styles or words differently per case. */
	kind: "needs_input" | "setup_failed" | "error" | "stopped" | "creating" | "draft" | "working" | "background" | "done" | "done_open" | "merged";
	label: string;
	tone: "ok" | "warn" | "danger" | "info" | "neutral";
	/** Position in Explore → Draft → Working → Done (0–3). */
	stageIndex: number;
	/** A done project: where its branches stand on the way to merged, when it changed anything. */
	ship?: ContainerShip | null;
}

/**
 * Where a done project's work stands on the way into its base branch, from its worktrees: uncommitted or unpushed
 * work (`needs_push`), a pushed branch without a pull request (`needs_pr`), an open one that conflicts, that GitHub is
 * still checking, or that can be merged, and every branch merged (`merged`).
 */
export type ContainerShip = "needs_push" | "needs_pr" | "conflicts" | "checking" | "mergeable" | "merged";

/** What `shipState` reads of a project's repository (the `ContainerRepo` of the contract). */
export interface ContainerShipRepo {
	mode: "worktree" | "readonly";
	commits: number;
	dirty: number;
	unpushed: number;
	pushed: boolean;
	pr: { state: "open" | "closed" | "merged"; mergeable: "mergeable" | "conflicting" | "unknown" } | null;
}

/** The ship state of a project's worktrees; null when none of them has work (nothing to push or merge). */
export function shipState(repos: readonly ContainerShipRepo[]): ContainerShip | null {
	const work = repos.filter((r) => r.mode === "worktree" && (r.commits > 0 || r.dirty > 0 || r.pr));
	if (work.length === 0) return null;
	const left = work.filter((r) => r.pr?.state !== "merged");
	if (left.length === 0) return "merged";
	if (left.some((r) => r.dirty > 0 || r.unpushed > 0 || !r.pushed)) return "needs_push";
	if (left.some((r) => r.pr?.state !== "open")) return "needs_pr";
	if (left.some((r) => r.pr?.mergeable === "conflicting")) return "conflicts";
	if (left.some((r) => r.pr?.mergeable === "unknown")) return "checking";
	return "mergeable";
}

/** A ship state as the status reads it. */
export const SHIP_STATUS: Record<ContainerShip, { label: string; tone: ContainerStatusInfo["tone"] }> = {
	needs_push: { label: "Ready to push", tone: "warn" },
	needs_pr: { label: "Ready for PR", tone: "warn" },
	conflicts: { label: "PR conflicts", tone: "danger" },
	checking: { label: "PR open", tone: "info" },
	mergeable: { label: "Ready to merge", tone: "ok" },
	merged: { label: "Merged", tone: "ok" },
};

/** A project's spec criteria: ticked of total, and whether someone accepted it with some still open ("Accept as is"). */
export interface ContainerStatusCriteria {
	done: number;
	total: number;
	/** Unticked criteria someone skipped one by one: they are neither met nor open. */
	skipped?: number;
	accepted?: boolean;
}

/** Skipped criteria, as a count or as the list a project's criteria carry. */
type SkippedCount = number | readonly unknown[];
const skippedCount = (skipped: SkippedCount | undefined): number => (typeof skipped === "number" ? skipped : (skipped?.length ?? 0));

/** Criteria neither ticked nor skipped: what still holds a done project up. */
export const criteriaLeft = (criteria: { done: number; total: number; skipped?: SkippedCount }): number => Math.max(0, criteria.total - criteria.done - skippedCount(criteria.skipped));

/** A worktree's pull request, as far as the status needs it. */
export interface ContainerStatusPr {
	state: "open" | "closed" | "merged";
}

/** Whether every pull request of a project's worktrees is merged, and it has at least one. */
export function allPrsMerged(prs: readonly ContainerStatusPr[] | null | undefined): boolean {
	return !!prs?.length && prs.every((pr) => pr.state === "merged");
}

/** The pull requests of a project's worktrees, from its repositories as the API gives them. */
export function worktreePrs(repos: readonly { mode?: string; pr?: ContainerStatusPr | null }[] | null | undefined): ContainerStatusPr[] {
	return (repos ?? []).flatMap((repo) => (repo.mode === "worktree" && repo.pr ? [repo.pr] : []));
}

/** How many criteria a done project still has open that nobody accepted: 0 when it is fully ticked, has none, or was accepted. */
export function openCriteriaCount(criteria: ContainerStatusCriteria | null | undefined): number {
	if (!criteria || criteria.accepted) return 0;
	return criteriaLeft(criteria);
}

/** An open criterion as the messages name it: its text, and the reason it was left open (`Open: …`) when there is one. */
export interface CriterionRef {
	text: string;
	reason?: string | null;
}

/** Ticked of total and how many are open, in the words every surface uses: `10 of 11 met, 1 open` (`, 1 skipped` after it when some are). */
export function criteriaLabel(criteria: { done: number; total: number; skipped?: SkippedCount }): string {
	const open = criteriaLeft(criteria);
	const skipped = skippedCount(criteria.skipped);
	return `${Math.min(criteria.done, criteria.total)} of ${criteria.total} met, ${open} open${skipped ? `, ${skipped} skipped` : ""}`;
}

/**
 * The open criteria in a sentence, for chat messages and pull requests: `1 of 11 criteria still open: “X” (why)`.
 * Names the first `max` of `open`, then "and N more". Empty when nothing is open.
 */
export function criteriaSentence(criteria: { done: number; total: number; skipped?: SkippedCount }, open: CriterionRef[], max = 3): string {
	const count = criteriaLeft(criteria);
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
 * An in-progress label ("Writing spec", "Working") is only given while a turn can still move: a turn that failed reads
 * "Failed", one that stopped short reads "Stopped". `direct`: the project skips the spec, so while it is created it is being set up.
 * A done project whose agent is at work again reads "Working" (it stays at the Done stage, which it falls back to).
 * A done project with spec criteria still unticked never reads plain "Done": it reads "K criteria open" (yellow) until
 * they are ticked or someone accepts it as it is. Without criteria (no spec), or once they are all ticked or accepted,
 * it reads where its branches stand (`ship`, from `shipState`): "Ready to push", "Ready for PR", "PR conflicts", "PR open",
 * "Ready to merge" or "Merged"; "Done" when it changed nothing or the caller has no repositories to give. A project whose agent left work running in the box (a test run, a dev server) reads "Working in
 * background" at the Draft, Working and Done stages until the agent picks it up.
 * A draft reads "Draft" only while no agent is at it: a turn that runs there (a chat message after a Stop, a question
 * about the spec) reads "Working", as it does at the Done stage, and the stage stays Draft.
 * `prs`: a done project whose worktree pull requests are all merged (at least one) reads "Merged"; one merged and
 * another open or closed stays "Done". Derived from the pull requests, never stored.
 */
export function containerStatusInfo(status: ContainerStatus, options: { direct?: boolean; agentState: ContainerAgentState; criteria?: ContainerStatusCriteria | null; ship?: ContainerShip | null; prs?: readonly ContainerStatusPr[] | null }): ContainerStatusInfo {
	const { direct = false, agentState, criteria, ship = null, prs } = options;
	const stageIndex = STAGE[status];
	if (agentState === "background" && status !== "creating") return { kind: "background", label: "Working in background", tone: "info", stageIndex };
	if (status === "done") {
		if (agentState === "running") return { kind: "working", label: "Working", tone: "info", stageIndex };
		if (allPrsMerged(prs)) return { kind: "merged", label: "Merged", tone: "ok", stageIndex };
		const open = openCriteriaCount(criteria);
		if (open > 0) return { kind: "done_open", label: `${open} ${open === 1 ? "criterion" : "criteria"} open`, tone: "warn", stageIndex, ...(ship && { ship }) };
		return ship ? { kind: "done", ...SHIP_STATUS[ship], stageIndex, ship } : { kind: "done", label: "Done", tone: "ok", stageIndex };
	}
	if (agentState === "awaiting_input") return { kind: "needs_input", label: "Needs input", tone: "warn", stageIndex };
	if (status === "creating") {
		if (agentState === "error") return { kind: "setup_failed", label: "Setup failed", tone: "danger", stageIndex };
		return { kind: "creating", label: direct ? "Setting up" : "Writing spec", tone: "info", stageIndex };
	}
	// A draft whose agent failed stays "Draft": the stage is right and the spec pane says what went wrong.
	if (status === "draft" && agentState === "running") return { kind: "working", label: "Working", tone: "info", stageIndex };
	if (status === "draft") return { kind: "draft", label: "Draft", tone: "neutral", stageIndex };
	if (agentState === "error") return { kind: "error", label: "Failed", tone: "danger", stageIndex };
	if (agentState === "idle") return { kind: "stopped", label: "Stopped", tone: "neutral", stageIndex };
	return { kind: "working", label: "Working", tone: "info", stageIndex };
}

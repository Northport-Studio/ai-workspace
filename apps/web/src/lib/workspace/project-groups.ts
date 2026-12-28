import type { NavKindSection, StatusTone } from "@yard/shared/ui";
import { containerStatusInfo, worktreePrs } from "@yard/shared/ui/app/container-status.ts";
import { docState, type DocMergeState, type DocState } from "@yard/shared/ui/app/doc-state.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { containerProgress, projectPlan, projectTestRuns, statusShip, testCaption, testsFailing } from "#lib/container/progress.ts";

/**
 * What a project needs, the same in the Projects menu, the projects sidebar and the home page's "Needs you":
 * the agent asked something (`needs_you`), the work is done and waits for a review and a push (`review`), the
 * agent is at it (`running`, at whatever stage the project is), or it is a draft or stopped with no agent at work (`drafts`).
 * `merge`: someone is happy with the finished work and marked it ready to merge: it is out of the active lists, in Ready
 * to merge, until it is queued and merged (or its agent works again).
 */
export type ProjectGroup = "needs_you" | "review" | "running" | "drafts" | "merge";

export const GROUP_ORDER: ProjectGroup[] = ["needs_you", "drafts", "review", "running", "merge"];
/**
 * The sections of the sidebar's Projects list, top to bottom: what needs you, then drafts (a draft waits for someone
 * to review its spec and start it, so it is not buried under the work in progress), then working, then ready.
 */
export const SIDEBAR_SECTIONS: readonly { id: NavKindSection["id"]; group: ProjectGroup; label: string }[] = [
	{ id: "needs_you", group: "needs_you", label: "Needs you" },
	{ id: "drafts", group: "drafts", label: "Drafts" },
	{ id: "working", group: "running", label: "Working" },
	{ id: "ready", group: "review", label: "Ready" },
];

/** `repos`, when given, lets a done project read where its branches stand, and "Merged" once its pull requests are all merged. */
type ProjectLike = Pick<ContainerDto, "status" | "agentState" | "flow" | "criteria" | "setup"> & { repos?: ContainerDto["repos"]; readyToMergeAt?: string | null };

/** Marked ready to merge, and still finished work: a question or a new turn puts it back among the active projects. */
export function readyToMerge(container: ProjectLike): boolean {
	return !!container.readyToMergeAt && container.status === "done" && container.agentState !== "running" && container.agentState !== "awaiting_input";
}

export function projectStatus(container: ProjectLike): { label: string; tone: StatusTone; kind: ReturnType<typeof containerStatusInfo>["kind"]; ship?: ReturnType<typeof containerStatusInfo>["ship"] } {
	const info = containerStatusInfo(container.status, {
		direct: container.flow === "direct",
		settingUp: !!container.setup,
		agentState: container.agentState,
		criteria: container.criteria ? { done: container.criteria.done, total: container.criteria.total, skipped: container.criteria.skipped?.length ?? 0, accepted: !!container.criteria.acceptedAt, priorities: container.criteria.breakdown?.priorities ?? null } : null,
		ship: container.repos ? statusShip({ status: container.status, repos: container.repos }) : null,
		prs: worktreePrs(container.repos),
	});
	return { label: info.label, tone: info.tone, kind: info.kind, ...(info.ship && { ship: info.ship }) };
}

/**
 * A project's one doc state (New, Working, Waiting for approval, Ready to merge, Merging, Done, Conflict, Failed,
 * Stalled), the one place the web app reads it from a project, so the doc, the sidebar, Home, the board and the phone
 * agree. `mergeItem` is the project's latest merge-queue item; `lastEventAt` the agent's last event, for Stalled.
 */
export function projectDocState(
	container: ProjectLike & Partial<Pick<ContainerDto, "progress" | "plan">>,
	options: { mergeItem?: { state: DocMergeState } | null; lastEventAt?: string | number | null; now?: number } = {},
): DocState {
	const plan = container.progress !== undefined || container.plan !== undefined ? projectPlan({ progress: container.progress ?? null, plan: container.plan ?? null } as Pick<ContainerDto, "progress" | "plan">) : null;
	return docState({
		status: container.status,
		agentState: container.agentState,
		settingUp: !!container.setup,
		criteria: container.criteria ? { done: container.criteria.done, total: container.criteria.total, skipped: container.criteria.skipped?.length ?? 0, accepted: !!container.criteria.acceptedAt, priorities: container.criteria.breakdown?.priorities ?? null } : null,
		repos: container.repos ?? null,
		mergeItem: options.mergeItem ?? null,
		progressBlocked: !!plan?.stuck,
		lastEventAt: options.lastEventAt ?? null,
		now: options.now ?? Date.now(),
	});
}

/**
 * The Projects page's groups, finer than `ProjectGroup`: done work is split into what waits for a review, what waits
 * to be shipped (push, PR, merge) and what is merged, and a stopped project is not listed under Draft.
 */
export type PageGroup = "needs_you" | "running" | "review" | "ship" | "merge" | "merged" | "stopped" | "drafts";

/**
 * A project's group on the Projects page and the word its row reads, from one mapping, so the word always agrees with
 * the group's heading: under "Ready to review" a row never reads "Ready to push" or "Finished".
 */
export function pageState(container: ProjectLike): { group: PageGroup; label: string; tone: StatusTone } {
	if (container.agentState === "awaiting_input") return { group: "needs_you", label: "Needs input", tone: "warn" };
	const status = projectStatus(container);
	const word = { label: status.label, tone: status.tone };
	if (readyToMerge(container) && status.kind !== "merged" && status.ship !== "merged") return { group: "merge", label: "Ready to merge", tone: "ok" };
	switch (status.kind) {
		case "needs_input":
		case "setup_failed":
		case "error":
			return { group: "needs_you", ...word };
		case "working":
		case "background":
		case "creating":
			return { group: "running", ...word };
		case "merged":
			return { group: "merged", ...word };
		case "done":
			if (status.ship === "merged") return { group: "merged", ...word };
			return status.ship ? { group: "ship", ...word } : { group: "review", label: "Ready to review", tone: "ok" };
		case "done_open":
			return { group: "review", ...word };
		case "stopped":
			return { group: "stopped", ...word };
		default:
			return { group: "drafts", ...word };
	}
}

/**
 * Where a project's work is, in a few muted words, for the State column of the Projects page: the group's heading
 * already says what it needs, so the row says how far it is ("Asks a question", "Spec waits for review", "Step 3 of
 * 5", "Tests pass", "Not started"). `tone` marks what went wrong (`danger`: failing tests, a failed agent) or is stuck.
 */
export function pageWhere(container: ContainerDto): { label: string; tone: "muted" | "warn" | "danger" } {
	const muted = (label: string) => ({ label, tone: "muted" as const });
	const status = projectStatus(container);
	if (container.agentState === "awaiting_input" || status.kind === "needs_input") return muted("Asks a question");
	if (status.kind === "setup_failed" || status.kind === "error") return { label: status.label, tone: "danger" };
	const spec = container.flow === "spec";
	if (status.kind === "creating") return muted(spec ? "Writing the spec" : "Starting");
	if (status.kind === "draft") return muted(spec ? "Spec waits for review" : "Not started");
	const progress = containerProgress(container);
	const step = progress && progress.total > 0 ? (progress.source === "criteria" ? `${progress.done} of ${progress.total} criteria` : `Step ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`) : null;
	// The agent's last finished test run: how it came out.
	const runs = projectTestRuns(container).filter((run) => run.origin === "agent" && run.state !== "running");
	const last = runs.reduce<(typeof runs)[number] | null>((latest, run) => (!latest || run.startedAt > latest.startedAt ? run : latest), null);
	const unit = (n: number) => (last?.unit === "tests" || !last ? (n === 1 ? "test" : "tests") : n === 1 ? last.unit.slice(0, -1) : last.unit);
	const tests = last ? (last.failed ? { label: `${last.failed} ${unit(last.failed)} ${last.failed === 1 ? "fails" : "fail"}`, tone: "danger" as const } : last.passed ? muted("Tests pass") : null) : null;
	switch (status.kind) {
		case "working":
			if (progress?.blocked) return { label: step ? `Stuck at ${step[0]!.toLowerCase()}${step.slice(1)}` : "Stuck", tone: "warn" };
			return testsFailing(container) && tests ? tests : muted(step ?? "Working");
		case "background":
			return muted(testCaption(container) ? "Tests running" : "Runs in the background");
		case "stopped":
			return muted(step ? `Stopped at ${step[0]!.toLowerCase()}${step.slice(1)}` : "Stopped");
		case "merged":
			return muted("Merged");
		case "done":
		case "done_open":
			if (status.ship) return muted(status.label);
			return tests ?? muted(progress?.source === "criteria" ? `${progress.done} of ${progress.total} criteria met` : "No tests run");
		default:
			return muted(status.label);
	}
}

/** The word of a finished project (the `review` group) in the sidebar: "merged" once its work is merged, else "ready". */
export function finishedWord(container: ProjectLike): "merged" | "ready" {
	return pageState(container).group === "merged" ? "merged" : "ready";
}

export function projectGroup(container: ProjectLike): ProjectGroup {
	// At any stage: a finished project reads Done, but its agent asked something all the same.
	if (container.agentState === "awaiting_input") return "needs_you";
	const { kind } = projectStatus(container);
	if (kind === "needs_input" || kind === "setup_failed" || kind === "error") return "needs_you";
	if (readyToMerge(container) && kind !== "merged") return "merge";
	if (kind === "done" || kind === "done_open" || kind === "merged") return "review";
	if (kind === "working" || kind === "background" || kind === "creating") return "running";
	return "drafts";
}

/** The one next step, starting with a verb, as a row says it ("Answer the agent", "Review changes"). */
export function nextStep(container: ProjectLike): string {
	if (container.agentState === "awaiting_input") return "Answer the agent";
	if (readyToMerge(container)) return "Queue for merge";
	const { kind } = projectStatus(container);
	switch (kind) {
		case "needs_input":
			return "Answer the agent";
		case "setup_failed":
		case "error":
			return "Look at what failed";
		case "done":
		case "done_open":
			return "Review changes";
		case "draft":
			return "Review the spec";
		case "stopped":
			return "Resume the work";
		case "creating":
			return "Wait for the spec";
		default:
			return "Follow the work";
	}
}

/**
 * Keeps each project's place in its group while it stays there. `updatedAt` moves on every write to a project (its
 * progress, report, diff, test runs), so ordering by it reshuffles a group each time one of them settles. This
 * remembers when a project was first seen in its group (its `updatedAt` then) and orders by that; a project that
 * moves into a group is newer than what is there and goes to its top. One per list that must keep its order.
 */
export class GroupOrder {
	#seen = new Map<string, { group: ProjectGroup; since: string }>();

	/** When `item` came into the group it is in now, as an ISO time; the newest are listed first. */
	since(item: ProjectLike & { id: string; updatedAt: string }): string {
		const group = projectGroup(item);
		const seen = this.#seen.get(item.id);
		if (seen?.group === group) return seen.since;
		// First seen: its own time, so a fresh page lists as before. Moved: now, ahead of what was already there.
		const now = new Date().toISOString();
		const since = !seen || item.updatedAt > now ? item.updatedAt : now;
		this.#seen.set(item.id, { group, since });
		return since;
	}
}

/**
 * Projects in the order of their groups (drafts above the ones ready for review and the running ones, so a draft waiting to start is not buried), then
 * newest first within one (newest into the group, with `order`).
 */
export function groupProjects<T extends ProjectLike & { id: string; updatedAt: string }>(list: T[], order?: GroupOrder): { group: ProjectGroup; items: T[] }[] {
	// Every project is seen on every call, alone in its group too, so the one that moves in later is known to be new.
	const keys = new Map(list.map((item) => [item.id, order ? order.since(item) : item.updatedAt]));
	const key = (item: T) => keys.get(item.id)!;
	return GROUP_ORDER.map((group) => ({
		group,
		items: list.filter((item) => projectGroup(item) === group).sort((a, b) => key(b).localeCompare(key(a)) || a.id.localeCompare(b.id)),
	})).filter((entry) => entry.items.length > 0);
}

/**
 * Where to go once `closing` is closed: the project after it in the order the sidebar lists them, or the one before
 * when it was the last. Null when no other project is open (back to the board).
 */
export function nextProject<T extends ProjectLike & { id: string; updatedAt: string }>(list: T[], closing: string, groupOrder?: GroupOrder): T | null {
	const order = groupProjects(list, groupOrder).flatMap((entry) => entry.items);
	const at = order.findIndex((item) => item.id === closing);
	if (at < 0) return order[0] ?? null;
	return order[at + 1] ?? order[at - 1] ?? null;
}

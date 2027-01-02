/**
 * What a list row says of its work (the round-3 Items list): the agent on it, its step and how far along it is, the
 * diff it made, the one action it waits on (Review, Answer, Approve) and, while queued or planned, where it stands.
 * Pure: the row's item and its box (`containerId`, from the scope's containers in `ProjectsWork`).
 */
import type { ItemSummary } from "@yard/shared/contract";
import { agentName } from "@yard/shared/ui";
import { reasonLabel, stateWords } from "./format.ts";
import type { WorkContainer } from "./views/projects-table.ts";
import type { ItemTab } from "./tabs.ts";

export interface RowAction {
	label: string;
	/** The tab of the item it opens on. */
	tab: ItemTab;
	primary: boolean;
}

export interface RowWork {
	/** The agent's provider (`claude`), for its mark; null with no agent yet. */
	provider: string | null;
	/** Where it stands in plain words, and how far along: "Working · 3 of 5", "Ready for review", "Not started". */
	state: string;
	/** "Claude · running tests · 3 of 5": the agent and what it does now; null when nothing runs. */
	step: string | null;
	/** Done, 0 to 100, from its progress file or its plan; null without either. */
	progress: number | null;
	diff: { additions: number; deletions: number } | null;
	action: RowAction | null;
	/** Queued and planned rows: "next free slot", "after SHED-41", "no agent yet · Start work picks one". */
	note: string | null;
}

const ACTIONS: Partial<Record<ItemSummary["statusReason"], RowAction>> = {
	review: { label: "Review", tab: "changes", primary: true },
	ready_to_merge: { label: "Review", tab: "changes", primary: true },
	awaiting_input: { label: "Answer", tab: "conversation", primary: false },
	plan_approval: { label: "Approve", tab: "plan", primary: false },
	conflict: { label: "Resolve", tab: "changes", primary: false },
	error: { label: "See error", tab: "conversation", primary: false },
};

/** How far along: the progress file's steps, else the agent's plan. */
export function progressOf(container: Pick<WorkContainer, "progress" | "plan">): number | null {
	const steps = container.progress?.phases.flatMap((phase) => phase.steps) ?? [];
	if (steps.length) return Math.round((100 * steps.filter((s) => s.status === "done").length) / steps.length);
	if (container.plan.length) return Math.round((100 * container.plan.filter((t) => t.status === "completed").length) / container.plan.length);
	return null;
}

/** "3 of 5": the plan's step in progress, counted from one. */
function stepCount(container: Pick<WorkContainer, "plan">): string | null {
	const at = container.plan.findIndex((t) => t.status === "in_progress");
	return at >= 0 ? `${at + 1} of ${container.plan.length}` : null;
}

/**
 * A row's work. `queuedBefore` is the queued row ahead of it in the list (the oldest queued goes to the next free
 * slot), as the list orders the queue by when the items were made.
 */
export function rowWork(item: ItemSummary, container: WorkContainer | null, queuedBefore: string | null = null): RowWork {
	const provider = container?.agent.provider ?? null;
	const who = provider ? agentName(provider) : null;
	let step: string | null = null;
	if (item.status === "needs_you") {
		step = [who, reasonLabel(item.statusReason).toLowerCase()].filter(Boolean).join(" · ");
	} else if (container && item.status === "agents_working") {
		const doing = container.activity?.text ?? container.progress?.lastAction ?? null;
		step = [who, doing?.replace(/\.$/, "").toLowerCase(), stepCount(container)].filter(Boolean).join(" · ") || null;
	}
	const progress = container && item.status === "agents_working" ? progressOf(container) : null;
	const diff = container && container.additions + container.deletions > 0 ? { additions: container.additions, deletions: container.deletions } : null;
	const action = item.status === "needs_you" && !item.deletedAt ? (ACTIONS[item.statusReason] ?? null) : null;
	let note: string | null = null;
	if (item.status === "queued") note = item.statusReason === "held" ? "held by a usage limit" : queuedBefore ? `after ${queuedBefore}` : "next free slot";
	else if (item.status === "planned" && !provider && !item.assigneeAgentId) note = "no agent yet";
	const count = container && item.status === "agents_working" ? stepCount(container) : null;
	return { provider, state: [stateWords(item), count].filter(Boolean).join(" · "), step, progress, diff, action, note };
}

/** For each queued row, the queued row ahead of it: the list's queued items, oldest first. */
export function queueOrder(items: readonly ItemSummary[]): Map<string, string | null> {
	const queued = items.filter((item) => item.status === "queued" && item.statusReason !== "held").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	return new Map(queued.map((item, i) => [item.key, i ? queued[i - 1]!.key : null]));
}

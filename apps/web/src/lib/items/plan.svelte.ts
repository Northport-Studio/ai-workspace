/**
 * An item's Plan tab (step W12): the agent's progress phases and steps, the done criteria grouped Must / Should /
 * Nice to have (tick, skip with a note, take a skip back), the spec's references, and the approval bar while the
 * plan waits for a person ("Approve plan and run", "Request changes"). Pure shaping here, the actions on the
 * injected systems; the route page hands them in.
 */
import type { components } from "@yard/shared/client";
import type { Item, WorkResult } from "@yard/shared/contract";
import type { ItemContainer } from "./item.svelte.ts";

export type StepStatus = "pending" | "in_progress" | "done" | "blocked";
export interface PlanPhase {
	title: string;
	steps: { text: string; status: StepStatus; note: string | null; commit: string | null }[];
	done: number;
	total: number;
}

/** The plan's phases: the progress file's when the agent keeps one, else its plan as one phase. */
export function planPhases(container: Pick<ItemContainer, "progress" | "plan"> | null): PlanPhase[] {
	if (!container) return [];
	const phases = container.progress?.phases ?? [];
	const tally = (steps: PlanPhase["steps"]) => ({ done: steps.filter((s) => s.status === "done").length, total: steps.length });
	if (phases.some((p) => p.steps.length)) {
		return phases.filter((p) => p.steps.length).map((p, i) => {
			const steps = p.steps.map((s) => ({ text: s.text, status: s.status, note: s.note, commit: s.commit }));
			return { title: p.title ?? `Phase ${i + 1}`, steps, ...tally(steps) };
		});
	}
	const plan = container.plan ?? [];
	if (!plan.length) return [];
	const steps = plan.map((s) => ({ text: s.text, status: (s.status === "completed" ? "done" : s.status) as StepStatus, note: null, commit: null }));
	return [{ title: "Plan", steps, ...tally(steps) }];
}

export type CriterionPriority = "must" | "should" | "nice";
export const PRIORITY_LABELS: Record<CriterionPriority, string> = { must: "Must", should: "Should", nice: "Nice to have" };

export interface CriterionLine {
	text: string;
	state: "met" | "open" | "skipped";
	priority: CriterionPriority;
	/** Open: why it is not met yet. Skipped: the note it was skipped with. */
	reason: string | null;
	/** Open and blocked by the base branch: it does not hold the merge. */
	blocked: boolean;
	by: string | null;
}

/** A tile of the criteria: one priority's count (a spec not ranked has one tile, "Done criteria"). */
export interface CriteriaGroup {
	priority: CriterionPriority;
	label: string;
	done: number;
	total: number;
	skipped: number;
}

type Criteria = ItemContainer["criteria"];

/** The tiles: Must, Should, Nice to have with how many are met, for a ranked spec; one tile otherwise. */
export function criteriaGroups(criteria: Criteria | null | undefined): CriteriaGroup[] {
	if (!criteria || criteria.total === 0) return [];
	const ranked = criteria.breakdown?.marked ? criteria.breakdown.priorities : null;
	if (!ranked) return [{ priority: "must", label: "Done criteria", done: criteria.done, total: criteria.total, skipped: criteria.skipped.length }];
	return (["must", "should", "nice"] as const).map((priority) => ({ priority, label: PRIORITY_LABELS[priority], ...ranked[priority] })).filter((g) => g.total > 0);
}

/** Every criterion as a line: the open ones first (Must before Should before Nice), then the skipped, then the met. */
export function criterionLines(criteria: Criteria | null | undefined): CriterionLine[] {
	if (!criteria) return [];
	const rank: Record<CriterionPriority, number> = { must: 0, should: 1, nice: 2 };
	const open = criteria.open.map((c) => ({ text: c.text, state: "open" as const, priority: (c.priority ?? "must") as CriterionPriority, reason: c.reason, blocked: !!c.blocked, by: null }));
	open.sort((a, b) => rank[a.priority] - rank[b.priority]);
	return [
		...open,
		...criteria.skipped.map((c) => ({ text: c.text, state: "skipped" as const, priority: "must" as CriterionPriority, reason: c.reason, blocked: false, by: c.by?.name ?? null })),
		...criteria.ticks.map((c) => ({ text: c.text, state: "met" as const, priority: "must" as CriterionPriority, reason: null, blocked: false, by: null })),
	];
}

/** The spec's references: the docs, prototypes, files and projects it links. */
export function specRefs(container: Pick<ItemContainer, "linkedItems"> | null): { kind: components["schemas"]["ProjectLink"]["kind"]; id: string; label: string }[] {
	return (container?.linkedItems ?? []).map((l) => ({ kind: l.kind, id: l.id, label: l.label ?? l.id }));
}

export interface ItemPlanDeps {
	approve(itemId: string, note?: string): Promise<WorkResult>;
	requestChanges(itemId: string, note: string): Promise<WorkResult>;
	skip(containerId: string, text: string, reason: string): Promise<unknown>;
	restore(containerId: string, text: string): Promise<unknown>;
}

/** What the Plan tab draws and calls: an `ItemPlan`, or `readOnlyPlan` where nothing can be changed. */
export interface PlanView {
	waiting: boolean;
	phases: PlanPhase[];
	criteria: CriteriaGroup[];
	lines: CriterionLine[];
	refs: ReturnType<typeof specRefs>;
	busy: "approve" | "changes" | "skip" | "restore" | null;
	error: string | null;
	note: string | null;
	skipping: { text: string; reason: string } | null;
	approve(): unknown;
	askChanges(): void;
	cancelChanges(): void;
	sendChanges(): unknown;
	askSkip(text: string): void;
	skip(): unknown;
	restore(text: string): unknown;
}

/** The Plan tab with nothing to press (the list's split detail, a story): the container's plan as it is. */
export function readOnlyPlan(container: ItemContainer | null): PlanView {
	const none = () => {};
	return {
		waiting: false,
		phases: planPhases(container),
		criteria: criteriaGroups(container?.criteria),
		lines: criterionLines(container?.criteria),
		refs: specRefs(container),
		busy: null,
		error: null,
		note: null,
		skipping: null,
		approve: none,
		askChanges: none,
		cancelChanges: none,
		sendChanges: none,
		askSkip: none,
		skip: none,
		restore: none,
	};
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

export class ItemPlan implements PlanView {
	busy = $state<"approve" | "changes" | "skip" | "restore" | null>(null);
	error = $state<string | null>(null);
	/** Request changes: the note being written; null while the field is closed. */
	note = $state<string | null>(null);
	/** Skip with a note: the criterion and its note. */
	skipping = $state<{ text: string; reason: string } | null>(null);

	constructor(
		private readonly deps: ItemPlanDeps,
		private readonly item: () => Pick<Item, "id" | "statusReason"> | null,
		private readonly container: () => ItemContainer | null,
		/** After an action: the page reads the item again. */
		private readonly changed: () => void = () => {},
	) {}

	/** The agent planned first and the plan waits for a person. */
	get waiting(): boolean {
		return this.item()?.statusReason === "plan_approval";
	}

	get phases(): PlanPhase[] {
		return planPhases(this.container());
	}

	get criteria(): CriteriaGroup[] {
		return criteriaGroups(this.container()?.criteria);
	}

	get lines(): CriterionLine[] {
		return criterionLines(this.container()?.criteria);
	}

	get refs() {
		return specRefs(this.container());
	}

	async #run(kind: NonNullable<ItemPlan["busy"]>, act: () => Promise<unknown>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = kind;
		this.error = null;
		try {
			await act();
			this.changed();
			return true;
		} catch (err) {
			this.error = errorOf(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	approve(): Promise<boolean> {
		const it = this.item();
		return it ? this.#run("approve", () => this.deps.approve(it.id)) : Promise.resolve(false);
	}

	askChanges(): void {
		this.note = this.note ?? "";
	}

	cancelChanges(): void {
		this.note = null;
	}

	async sendChanges(): Promise<boolean> {
		const it = this.item();
		const note = this.note?.trim();
		if (!it || !note) return false;
		const ok = await this.#run("changes", () => this.deps.requestChanges(it.id, note));
		if (ok) this.note = null;
		return ok;
	}

	askSkip(text: string): void {
		this.skipping = { text, reason: "" };
	}

	async skip(): Promise<boolean> {
		const c = this.container();
		const s = this.skipping;
		if (!c || !s) return false;
		const ok = await this.#run("skip", () => this.deps.skip(c.id, s.text, s.reason));
		if (ok) this.skipping = null;
		return ok;
	}

	restore(text: string): Promise<boolean> {
		const c = this.container();
		return c ? this.#run("restore", () => this.deps.restore(c.id, text)) : Promise.resolve(false);
	}
}

import type { NextStepAction } from "@yard/shared/ui";
import type { PlanStep } from "./PlanSteps.svelte";

/** The sample plan the "agent" works through; nothing runs. */
const PLAN = [
	{ id: "read", text: "Read the asset grid and its selection hooks", kind: "read" },
	{ id: "plan", text: "Plan: selection state, shift-range, floating bar", kind: "plan" },
	{ id: "state", text: "Selection state + shift-range", kind: "edit" },
	{ id: "bar", text: "Floating bar: Move to folder, Delete", kind: "edit" },
	{ id: "verify", text: "Run the tests and check the criteria", kind: "verify" },
];

export const CRITERIA = ["Shift-click selects a range", "The floating bar moves and deletes the selection", "Delete can be undone for 8 seconds"];

type Road = "draft" | "working" | "done" | "pushed" | "prs" | "merged" | "closed";

/**
 * The life of a project on sample data: a drafted spec, Work, the agent's plan ticking through, then the
 * road from Done to closed (push, pull requests, merge, close), worded as `apps/web/src/lib/container/done-bar.ts` words it. The real project page is `apps/web/src/lib/container`.
 */
export class SpecFlowDemo {
	road = $state<Road>("draft");
	/** How many plan steps are done; the next one is running. */
	progress = $state(0);
	said = $state("The spec is drafted. Work hands it to the project's agent.");

	#timer: ReturnType<typeof setInterval> | null = null;

	state = $derived<"draft" | "working" | "done">(this.road === "draft" || this.road === "closed" ? "draft" : this.road === "working" ? "working" : "done");
	steps = $derived<PlanStep[]>(PLAN.map((s, i) => ({ ...s, state: i < this.progress ? "done" : i === this.progress && this.road === "working" ? "running" : "pending" })));
	criteriaDone = $derived(this.road === "working" ? Math.min(CRITERIA.length, Math.max(0, this.progress - 2)) : this.road === "draft" ? 0 : CRITERIA.length);
	stepText = $derived(`step ${Math.min(this.progress + 1, PLAN.length)}/${PLAN.length} · ${PLAN[Math.min(this.progress, PLAN.length - 1)]!.text}`);

	done = $derived.by((): { head: string; text: string; actions: NextStepAction[] } => {
		const close: NextStepAction = { id: "close", label: "Close project" };
		const pushed: NextStepAction = { id: "push", label: "Push changes", reason: "Push changes: everything committed is already on GitHub." };
		if (this.road === "pushed") return { head: "Done", text: "The branches are on GitHub. Open pull requests to get them reviewed.", actions: [pushed, { id: "prs", label: "Open pull requests", primary: true }, close] };
		if (this.road === "prs") return { head: "PRs open", text: "northport/atlas #128 · waiting for review. Merge when it is approved.", actions: [pushed, { id: "merge-close", label: "Merge PRs and finish", primary: true, more: [{ id: "merge", label: "Merge PRs only" }] }, close] };
		if (this.road === "merged") return { head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ ...close, primary: true }] };
		return {
			head: "Done",
			text: "northport/atlas has commits that are not on GitHub yet. Push them, then open pull requests.",
			actions: [{ id: "push", label: "Push changes", primary: true }, { id: "prs", label: "Open pull requests", reason: "Open pull requests: push first, a pull request is opened from the branch on GitHub." }, close],
		};
	});

	start() {
		this.road = "working";
		this.progress = 0;
		this.said = "The agent plans first, then works through the plan in its own container.";
		this.#stopTimer();
		this.#timer = setInterval(() => this.#tick(), 1100);
	}

	#tick() {
		this.progress++;
		if (this.progress < PLAN.length) return;
		this.#stopTimer();
		this.road = "done";
		this.said = "Done. The bar always says the next step.";
	}

	stop() {
		this.#stopTimer();
		this.road = "draft";
		this.progress = 0;
		this.said = "Stopped. The spec stays; Work begins again.";
	}

	act(id: string) {
		if (id === "push") (this.road = "pushed"), (this.said = "Pushed as you: agents never push.");
		else if (id === "prs") (this.road = "prs"), (this.said = "The pull request is open, made as you. Review it on GitHub or in the Changes tab.");
		else if (id === "merge") (this.road = "merged"), (this.said = "Merged on GitHub, as you.");
		else if (id === "merge-close") (this.road = "closed"), (this.said = "Merged on GitHub, as you, then finished: the project stays readable under Done and can be reopened. Reset to go again.");
		else if (id === "close") (this.road = "closed"), (this.said = "Closed: the project is archived and can be reopened. Reset to go again.");
	}

	discard() {
		this.said = "In Yard, Discard deletes the drafted project. Here the sample stays.";
	}

	reset() {
		this.#stopTimer();
		this.road = "draft";
		this.progress = 0;
		this.said = "The spec is drafted. Work hands it to the project's agent.";
	}

	destroy() {
		this.#stopTimer();
	}

	#stopTimer() {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}
}

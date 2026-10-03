import type { PlanStep, SpecActionState, SpecDoneAction } from "@yard/shared/ui";

/** The sample plan the "agent" works through; nothing runs. */
const PLAN = [
	{ id: "read", text: "Read the asset grid and its selection hooks", kind: "read" },
	{ id: "plan", text: "Plan: selection state, shift-range, floating bar", kind: "plan" },
	{ id: "state", text: "Selection state + shift-range", kind: "edit" },
	{ id: "bar", text: "Floating bar: Move to folder, Delete", kind: "edit" },
	{ id: "verify", text: "Run the tests and check the criteria", kind: "verify" },
];

export const CRITERIA = ["Shift-click selects a range", "The floating bar moves and deletes the selection", "Delete can be undone for 8 seconds"];

type Road = "draft" | "working" | "done" | "pushed" | "prs" | "closed";

/**
 * The life of a project on sample data: a drafted spec, Start working, the agent's plan ticking through, then the
 * road from Done to closed (push, pull requests, close). The real project page is `apps/web/src/lib/container`.
 */
export class SpecFlowDemo {
	road = $state<Road>("draft");
	/** How many plan steps are done; the next one is running. */
	progress = $state(0);
	said = $state("The spec is drafted. Start working hands it to the project's agent.");

	#timer: ReturnType<typeof setInterval> | null = null;

	state = $derived<SpecActionState>(this.road === "draft" || this.road === "closed" ? "draft" : this.road === "working" ? "working" : "done");
	steps = $derived<PlanStep[]>(PLAN.map((s, i) => ({ ...s, state: i < this.progress ? "done" : i === this.progress && this.road === "working" ? "running" : "pending" })));
	criteriaDone = $derived(this.road === "working" ? Math.min(CRITERIA.length, Math.max(0, this.progress - 2)) : this.road === "draft" ? 0 : CRITERIA.length);
	stepText = $derived(`step ${Math.min(this.progress + 1, PLAN.length)}/${PLAN.length} · ${PLAN[Math.min(this.progress, PLAN.length - 1)]!.text}`);

	done = $derived.by((): { head: string; text: string; actions: SpecDoneAction[] } => {
		if (this.road === "pushed") return { head: "Pushed", text: "the branch is on GitHub as you. Open a pull request to have it reviewed.", actions: [{ id: "prs", label: "Open pull request", primary: true }] };
		if (this.road === "prs") return { head: "PR open", text: "review and merge it on GitHub or here, then close the project.", actions: [{ id: "close", label: "Close project", primary: true }] };
		return { head: "Done", text: "every criterion is met. Push the branch to GitHub next.", actions: [{ id: "push", label: "Push ctr/bulk-select", primary: true }] };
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
		this.said = "Stopped. The spec stays; Start working begins again.";
	}

	act(id: string) {
		if (id === "push") (this.road = "pushed"), (this.said = "Pushed as you: agents never push.");
		else if (id === "prs") (this.road = "prs"), (this.said = "The pull request is open, made as you.");
		else if (id === "close") (this.road = "closed"), (this.said = "Closed: the project is archived and can be reopened. Reset to go again.");
	}

	discard() {
		this.said = "In Yard, Discard deletes the drafted project. Here the sample stays.";
	}

	reset() {
		this.#stopTimer();
		this.road = "draft";
		this.progress = 0;
		this.said = "The spec is drafted. Start working hands it to the project's agent.";
	}

	destroy() {
		this.#stopTimer();
	}

	#stopTimer() {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}
}

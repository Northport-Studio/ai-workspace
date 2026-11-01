import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type GoalDto = components["schemas"]["Goal"];
export type GoalStageDto = components["schemas"]["GoalStage"];
export type GoalChangeDto = components["schemas"]["GoalChange"];
export type GoalIterationDto = components["schemas"]["GoalIteration"];
export type GoalAlwaysAskDto = components["schemas"]["GoalAlwaysAsk"];
export type CreateGoalBody = components["schemas"]["CreateGoalBody"];

/**
 * The goals of a workspace: the list the sidebar and Home show (without goal.md's counts), and each goal read in full
 * when its page or its canvas block is open. Kept live: every change arrives as `goals.changed` on the workspace
 * channel, and what is shown is read again.
 */
export class GoalsState {
	items = $state.raw<GoalDto[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Goals read in full (with goal.md's decisions), by id: those on screen. */
	full = $state.raw<Record<string, GoalDto>>({});
	/** Goals someone opened in full: read again on every change. */
	#watched = new Map<string, number>();
	#reading: Promise<void> | null = null;
	#again = false;

	constructor(readonly workspaceId: string) {}

	byId(id: string): GoalDto | undefined {
		return this.full[id] ?? this.items.find((g) => g.id === id);
	}

	bySlug(slug: string): GoalDto | undefined {
		return this.items.find((g) => g.slug === slug) ?? Object.values(this.full).find((g) => g.slug === slug);
	}

	/** Reads the list again; a read asked for while one runs is done once after it. */
	async load(): Promise<void> {
		if (this.#reading) {
			this.#again = true;
			return this.#reading;
		}
		this.#reading = (async () => {
			try {
				do {
					this.#again = false;
					const { goals } = await unwrap(api.GET("/v1/workspaces/{ws}/goals", { params: { path: { ws: this.workspaceId } } }));
					this.items = goals;
					this.error = null;
					this.loaded = true;
				} while (this.#again);
			} catch (err) {
				this.error = errorText(err);
			} finally {
				this.#reading = null;
			}
		})();
		return this.#reading;
	}

	/** Reads one goal in full. */
	async read(id: string): Promise<GoalDto | null> {
		try {
			const goal = await unwrap(api.GET("/v1/goals/{id}", { params: { path: { id } } }));
			this.#keep(goal);
			return goal;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	/** Keeps a goal read in full on screen, read again on every change; the returned function lets go of it. */
	watch(id: string): () => void {
		this.#watched.set(id, (this.#watched.get(id) ?? 0) + 1);
		void this.read(id);
		return () => {
			const n = (this.#watched.get(id) ?? 1) - 1;
			if (n > 0) this.#watched.set(id, n);
			else this.#watched.delete(id);
		};
	}

	/** `goals.changed`: the list, and the goals on screen (only the one named, when one is). */
	changed(goalId?: string): void {
		void this.load();
		for (const id of this.#watched.keys()) if (!goalId || goalId === id) void this.read(id);
	}

	#keep(goal: GoalDto): void {
		this.full = { ...this.full, [goal.id]: goal };
		if (this.items.some((g) => g.id === goal.id)) this.items = this.items.map((g) => (g.id === goal.id ? { ...goal, decisions: g.decisions } : g));
	}

	async create(body: CreateGoalBody): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/workspaces/{ws}/goals", { params: { path: { ws: this.workspaceId } }, body }));
		this.#keep(goal);
		void this.load();
		return goal;
	}

	async update(id: string, body: components["schemas"]["UpdateGoalBody"]): Promise<GoalDto> {
		const goal = await unwrap(api.PATCH("/v1/goals/{id}", { params: { path: { id } }, body }));
		this.#keep(goal);
		return goal;
	}

	async pause(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/pause", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}

	async resume(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/resume", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}

	async close(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/close", { params: { path: { id } } }));
		this.#keep(goal);
		void this.load();
		return goal;
	}

	/** Deletes the goal with its block, goal.md, its files and chat; its projects stay. */
	async delete(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/goals/{id}", { params: { path: { id } } }));
		this.items = this.items.filter((g) => g.id !== id);
		const { [id]: _gone, ...full } = this.full;
		this.full = full;
		void this.load();
	}

	async undo(id: string, change: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/changes/{change}/undo", { params: { path: { id, change } } }));
		this.#keep(goal);
		return goal;
	}

	async keepDesign(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/design/keep", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}

	/** "Run this stage": the project that runs it (made on its checkpoint, or the running stage's own). */
	async runStage(id: string, stage: number): Promise<{ containerId: string; slug: string }> {
		return unwrap(api.POST("/v1/goals/{id}/stages/{stage}/run", { params: { path: { id, stage } } }));
	}

	async stageFeedback(id: string, stage: number, text: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/stages/{stage}/feedback", { params: { path: { id, stage } }, body: { text } }));
		this.#keep(goal);
		return goal;
	}

	async rollback(id: string, stage: number): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/stages/{stage}/rollback", { params: { path: { id, stage } } }));
		this.#keep(goal);
		return goal;
	}

	/** Merge: the stage whose project is done goes into the merge queue. */
	async mergeStage(id: string, stage: number): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/stages/{stage}/merge", { params: { path: { id, stage } } }));
		this.#keep(goal);
		return goal;
	}

	/** Try again: a goal stopped after iterations that changed nothing carries on. */
	async retry(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/retry", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}

	async decideAll(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/decide-all", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}
}

/** What keeps a goal from its next iteration, in the words its next bar, sidebar row and canvas block all use; null when nothing does. */
export function waitingWords(goal: Pick<GoalDto, "waitingFor" | "readyToMerge" | "stages" | "stalls">): string | null {
	const building = goal.stages.find((s) => s.state === "building" || s.state === "paused");
	switch (goal.waitingFor) {
		case "question":
			return "Needs your answer";
		case "apps":
			return "App changes to approve";
		case "design":
			return "Review the design";
		case "merge":
			return `Stage ${goal.readyToMerge ?? building?.index ?? ""} is ready to merge`.replace("  ", " ");
		case "stage-question":
			return building ? `Stage ${building.index}'s agent asks something` : "A stage's agent asks something";
		case "always-ask":
			return "Needs your OK";
		case "stuck":
			return `Stuck after ${goal.stalls} tries`;
		case "paused":
			return "Paused";
		case "met":
			return "Goal met";
		default:
			return null;
	}
}

/** What the sidebar row and the canvas block say a goal is doing: what it waits for, else its iteration at work. */
export function goalStatus(goal: Pick<GoalDto, "state" | "needsYou" | "phase" | "waitingFor" | "readyToMerge" | "stages" | "stalls" | "iteration">): { label: string; tone: "warning" | "info" | "neutral" | "success" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.phase === "met" || goal.state === "done") return { label: "Goal met", tone: "success" };
	const words = waitingWords(goal);
	if (goal.waitingFor === "stuck") return { label: words!, tone: "danger" };
	if (words) return { label: words, tone: "warning" };
	if (goal.needsYou) return { label: "Needs you", tone: "warning" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	return { label: goal.iteration ? `Iteration ${goal.iteration.index}` : "Working", tone: "info" };
}

/** Why an iteration started, in a few words. */
export const ITERATION_REASON: Record<NonNullable<GoalDto["iteration"]>["reason"], string> = {
	first: "The goal was set",
	continue: "Carried on",
	answered: "You answered",
	note: "A note from the chat",
	"design-kept": "The design was kept",
	"design-timeout": "Design kept after a day",
	"stage-start": "A stage started",
	"stage-finished": "A stage was queued for merge",
	"stage-merged": "A stage was merged",
	"stage-stuck": "A stage's project stopped",
	"project-finished": "A project finished",
	"project-stuck": "A project got stuck",
	"apps-applied": "App changes were settled",
	resumed: "Resumed",
	verify: "Checking the goal is met",
	retry: "Tried again",
};

/** How an iteration ended, in a word. */
export const ITERATION_OUTCOME: Record<NonNullable<NonNullable<GoalDto["iteration"]>["outcome"]>, string> = { progress: "moved it on", waiting: "waits for you", "no-change": "changed nothing", error: "failed" };

/** "31 h", "45 min": a goal's agent time. */
export function agentTime(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes} min`;
	const hours = ms / 3_600_000;
	return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
}

/** "$48", "$3.20": a goal's cost, as it is stored (US dollars). */
export function goalCost(usd: number): string {
	return usd >= 100 ? `$${Math.round(usd)}` : `$${usd.toFixed(usd < 10 ? 2 : 0)}`;
}

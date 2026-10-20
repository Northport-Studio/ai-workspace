import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type GoalDto = components["schemas"]["Goal"];
export type GoalStageDto = components["schemas"]["GoalStage"];
export type GoalChangeDto = components["schemas"]["GoalChange"];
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

	async decideAll(id: string): Promise<GoalDto> {
		const goal = await unwrap(api.POST("/v1/goals/{id}/decide-all", { params: { path: { id } } }));
		this.#keep(goal);
		return goal;
	}
}

/** What the sidebar row and the canvas block say a goal is doing. */
export function goalStatus(goal: Pick<GoalDto, "state" | "needsYou" | "phase">): { label: string; tone: "warning" | "info" | "neutral" | "success" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.phase === "met" || goal.state === "done") return { label: "Goal met", tone: "success" };
	if (goal.needsYou) return { label: "Needs you", tone: "warning" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	return { label: "Working", tone: "info" };
}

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

import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type GoalDto = components["schemas"]["Goal"];
export type GoalBoardDto = components["schemas"]["GoalBoard"];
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
	/** The goal.md of each closed goal: not in `items`, and still not a doc to list. */
	closedDocIds = $state.raw<string[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Goals read in full (with goal.md's decisions), by id: those on screen. */
	full = $state.raw<Record<string, GoalDto>>({});
	/** The boards of the goals on screen, by goal. */
	boards = $state.raw<Record<string, GoalBoardDto>>({});
	/** A board's last read failed, by goal: what was shown stays. */
	boardErrors = $state.raw<Record<string, string>>({});
	/** Goals someone opened in full: read again on every change. */
	#watched = new Map<string, number>();
	#boardReads = new Map<string, number>();
	#reading: Promise<void> | null = null;
	#again = false;

	constructor(readonly workspaceId: string) {}

	/** What every doc list leaves out: the goal.md of each goal, open or closed (`goal-docs.ts`). */
	get ownDocs(): readonly { docId: string | null }[] {
		return [...this.items, ...this.closedDocIds.map((docId) => ({ docId }))];
	}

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
					const { goals, closedDocIds } = await unwrap(api.GET("/v1/workspaces/{ws}/goals", { params: { path: { ws: this.workspaceId } } }));
					this.items = goals;
					this.closedDocIds = closedDocIds;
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
		void this.readBoard(id);
		return () => {
			const n = (this.#watched.get(id) ?? 1) - 1;
			if (n > 0) this.#watched.set(id, n);
			else this.#watched.delete(id);
		};
	}

	/** `goals.changed`: the list, and the goals on screen (only the one named, when one is). */
	changed(goalId?: string): void {
		void this.load();
		for (const id of this.#watched.keys()) if (!goalId || goalId === id) {
			void this.read(id);
			void this.readBoard(id);
		}
	}

	/** Reads a goal's board; a late answer never overwrites a newer one. */
	async readBoard(id: string): Promise<void> {
		const seq = (this.#boardReads.get(id) ?? 0) + 1;
		this.#boardReads.set(id, seq);
		try {
			const board = await unwrap(api.GET("/v1/goals/{id}/board", { params: { path: { id } } }));
			if (this.#boardReads.get(id) === seq) this.#keepBoard(board);
		} catch (err) {
			if (this.#boardReads.get(id) === seq) this.boardErrors = { ...this.boardErrors, [id]: errorText(err) };
		}
	}

	#keepBoard(board: GoalBoardDto): void {
		this.#boardReads.set(board.goalId, (this.#boardReads.get(board.goalId) ?? 0) + 1);
		this.boards = { ...this.boards, [board.goalId]: board };
		const { [board.goalId]: _settled, ...errors } = this.boardErrors;
		this.boardErrors = errors;
	}

	/** Approve plan: it starts on the caller's account, or waits in Next up with no room for it. */
	async approve(id: string, project: string): Promise<void> {
		this.#keepBoard(await unwrap(api.POST("/v1/goals/{id}/projects/{project}/approve", { params: { path: { id, project } } })));
	}

	/** Not now: back to Next up, unstarted. */
	async notNow(id: string, project: string): Promise<void> {
		this.#keepBoard(await unwrap(api.POST("/v1/goals/{id}/projects/{project}/not-now", { params: { path: { id, project } } })));
	}

	/** Moves a card within its column, or to another with the same result as that column's button. */
	async move(id: string, project: string, position: number, column?: "forYou" | "nextUp" | "working" | "done"): Promise<void> {
		this.#keepBoard(await unwrap(api.PUT("/v1/goals/{id}/projects/{project}/position", { params: { path: { id, project } }, body: { position, ...(column ? { column } : {}) } })));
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

/** What keeps a goal from its next iteration, in the words its sidebar row and canvas block use; null when nothing does. */
export function waitingWords(goal: Pick<GoalDto, "waitingFor" | "stalls">): string | null {
	switch (goal.waitingFor) {
		case "question":
			return "Needs your answer";
		case "apps":
			return "App changes to approve";
		case "merge":
			return "Ready to merge";
		case "stage-question":
			return "A project's agent asks something";
		case "review":
			return "Cards to review";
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
export function goalStatus(goal: Pick<GoalDto, "state" | "needsYou" | "waitingFor" | "stalls" | "iteration">): { label: string; tone: "warning" | "info" | "neutral" | "success" | "danger" } {
	if (goal.state === "paused") return { label: "Paused", tone: "neutral" };
	if (goal.waitingFor === "met" || goal.state === "done") return { label: "Goal met", tone: "success" };
	const words = waitingWords(goal);
	if (goal.waitingFor === "stuck") return { label: words!, tone: "danger" };
	if (words) return { label: words, tone: "warning" };
	if (goal.needsYou) return { label: "Needs you", tone: "warning" };
	if (goal.state === "error") return { label: "Stopped", tone: "danger" };
	return { label: goal.iteration ? `Iteration ${goal.iteration.index}` : "Working", tone: "info" };
}

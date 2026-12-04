/*
 * Plan: a workspace's cycles (and events), their goals per area, and tasks — placed in weeks by `plannedOn`, on a
 * board by status, or in the backlog without a cycle. Changes arrive as `plan.changed` on the workspace channel.
 */
import type { CycleDto, Milestone, TaskDto, TaskStatus } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

type CreateTask = { title: string; body?: string; status?: TaskStatus; assigneeId?: string | null; cycleId?: string | null; cycleGoalId?: string | null; plannedOn?: string | null };
type TaskChange = Partial<{ title: string; body: string | null; status: TaskStatus; assigneeId: string | null; cycleId: string | null; cycleGoalId: string | null; plannedOn: string | null; dueOn: string | null; containerId: string | null; position: number }>;

const DAY = 86_400_000;
const parse = (day: string) => Date.parse(`${day}T00:00:00Z`);
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => format(parse(day) + n * DAY);
export const today = (): string => format(Date.now() - new Date().getTimezoneOffset() * 60_000);

export interface Week {
	/** Its first day (the cycle's start for the first week). */
	from: string;
	/** Its last day, within the cycle. */
	to: string;
	label: string;
	current: boolean;
	past: boolean;
	milestones: Milestone[];
}

/** One week per seven days from the start date; none for an event shorter than a week. */
export function weeksOf(cycle: Pick<CycleDto, "startsOn" | "endsOn" | "milestones" | "kind">, now: string = today()): Week[] {
	const length = (parse(cycle.endsOn) - parse(cycle.startsOn)) / DAY + 1;
	if (cycle.kind === "event" && length < 7) return [];
	const weeks: Week[] = [];
	for (let from = cycle.startsOn, n = 1; from <= cycle.endsOn; from = addDays(from, 7), n++) {
		const last = addDays(from, 6);
		const to = last < cycle.endsOn ? last : cycle.endsOn;
		weeks.push({ from, to, label: `Week ${n}`, current: from <= now && now <= to, past: to < now, milestones: cycle.milestones.filter((m) => from <= m.on && m.on <= to) });
	}
	return weeks;
}

/** The week a day falls in, or -1 outside the cycle. */
export const weekIndex = (weeks: Week[], day: string | null): number => (day ? weeks.findIndex((week) => week.from <= day && day <= week.to) : -1);

/** The cycle running today, else the next one, else the latest. */
export function currentCycle(cycles: CycleDto[], now: string = today()): CycleDto | null {
	const running = cycles.find((c) => c.kind === "cycle" && c.startsOn <= now && now <= c.endsOn);
	if (running) return running;
	const next = cycles.filter((c) => c.kind === "cycle" && c.startsOn > now).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
	return next ?? cycles[0] ?? null;
}

export const STATUS_LABEL: Record<TaskStatus, string> = { todo: "To do", doing: "Doing", review: "In review", done: "Done", dropped: "Dropped" };
export const BOARD: TaskStatus[] = ["todo", "doing", "review", "done"];

/** Done tasks and the merged pull requests of their projects, for a past week. */
export function doneIn(tasks: TaskDto[], week: Week): { tasks: TaskDto[]; pulls: { number: number; url: string; task: string }[] } {
	const done = tasks.filter((task) => task.status === "done" && (weekIndex([week], task.doneAt?.slice(0, 10) ?? null) === 0 || (!task.doneAt && weekIndex([week], task.plannedOn) === 0)));
	const pulls = done.flatMap((task) => (task.project?.pulls ?? []).filter((pull) => pull.state === "merged").map((pull) => ({ number: pull.number, url: pull.url, task: task.ref })));
	return { tasks: done, pulls };
}

export class PlanState {
	cycles = $state<CycleDto[]>([]);
	archived = $state<CycleDto[]>([]);
	tasks = $state<TaskDto[]>([]);
	backlog = $state<TaskDto[]>([]);
	cycleId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly cycle = $derived<CycleDto | null>([...this.cycles, ...this.archived].find((c) => c.id === this.cycleId) ?? null);

	constructor(readonly workspaceId: string) {}

	start(): () => void {
		hub.start();
		return hub.subscribe(`ws:${this.workspaceId}`, (event) => event.name === "plan.changed" && void this.refresh(), { onReady: () => void this.refresh() });
	}

	async load(): Promise<void> {
		await this.#try(async () => {
			const ws = this.workspaceId;
			const [open, old] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws } } })),
				unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws }, query: { archived: "true" } } })),
			]);
			this.cycles = open.cycles;
			this.archived = old.cycles;
			if (!this.cycle) this.cycleId = currentCycle(this.cycles)?.id ?? this.archived[0]?.id ?? null;
			await this.loadTasks();
			this.loaded = true;
		});
	}

	#refreshing: Promise<void> | null = null;
	refresh(): Promise<void> {
		this.#refreshing ??= this.load().finally(() => (this.#refreshing = null));
		return this.#refreshing;
	}

	async loadTasks(): Promise<void> {
		const ws = this.workspaceId;
		const [inCycle, backlog] = await Promise.all([
			this.cycleId ? unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws }, query: { cycle: this.cycleId } } })) : { tasks: [] },
			unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws }, query: { backlog: "true" } } })),
		]);
		this.tasks = inCycle.tasks;
		this.backlog = backlog.tasks;
	}

	async select(id: string): Promise<void> {
		this.cycleId = id;
		await this.#try(() => this.loadTasks());
	}

	#put(cycle: CycleDto): void {
		const list = cycle.archivedAt ? "archived" : "cycles";
		const other = cycle.archivedAt ? "cycles" : "archived";
		this[other] = this[other].filter((c) => c.id !== cycle.id);
		this[list] = this[list].some((c) => c.id === cycle.id) ? this[list].map((c) => (c.id === cycle.id ? cycle : c)) : [cycle, ...this[list]].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
	}

	#putTask(task: TaskDto): void {
		const drop = (list: TaskDto[]) => list.filter((t) => t.id !== task.id);
		this.tasks = drop(this.tasks);
		this.backlog = drop(this.backlog);
		if (!task.cycleId) this.backlog = [...this.backlog, task];
		else if (task.cycleId === this.cycleId) this.tasks = [...this.tasks, task].sort((a, b) => a.position - b.position || a.number - b.number);
	}

	async #try<T>(run: () => Promise<T>): Promise<T | null> {
		try {
			this.error = null;
			return await run();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			return null;
		}
	}

	async createCycle(body: { name: string; startsOn: string; endsOn: string; kind?: "cycle" | "event" }): Promise<CycleDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/cycles", { params: { path: { ws: this.workspaceId } }, body: { kind: "cycle", ...body } })));
		if (made) {
			this.#put(made);
			await this.select(made.id);
		}
		return made;
	}

	async importCycle(body: { name: string; startsOn: string; endsOn: string; text: string }): Promise<CycleDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/cycles/import", { params: { path: { ws: this.workspaceId } }, body: { kind: "cycle", ...body } })));
		if (made) {
			this.#put(made);
			await this.select(made.id);
		}
		return made;
	}

	async updateCycle(id: string, body: Partial<{ name: string; startsOn: string; endsOn: string; milestones: Milestone[]; archived: boolean }>): Promise<void> {
		const next = await this.#try(() => unwrap(api.PATCH("/v1/cycles/{id}", { params: { path: { id } }, body })));
		if (next) this.#put(next);
	}

	async addGoal(cycleId: string, body: { area: string; title: string; driverId?: string | null; effort?: number | null; impact?: number | null }): Promise<boolean> {
		const next = await this.#try(() => unwrap(api.POST("/v1/cycles/{id}/goals", { params: { path: { id: cycleId } }, body })));
		if (next) this.#put(next);
		return !!next;
	}

	async updateGoal(id: string, body: Partial<{ area: string; title: string; driverId: string | null; effort: number | null; impact: number | null }>): Promise<void> {
		const next = await this.#try(() => unwrap(api.PATCH("/v1/cycle-goals/{id}", { params: { path: { id } }, body })));
		if (next) this.#put(next);
	}

	async removeGoal(id: string): Promise<void> {
		if (await this.#try(() => unwrap(api.DELETE("/v1/cycle-goals/{id}", { params: { path: { id } } })))) await this.refresh();
	}

	/** Moves a goal one place up (-1) or down (1). */
	async moveGoal(cycle: CycleDto, id: string, by: -1 | 1): Promise<void> {
		const ids = cycle.goals.map((goal) => goal.id);
		const at = ids.indexOf(id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= ids.length) return;
		[ids[at], ids[to]] = [ids[to]!, ids[at]!];
		this.#put({ ...cycle, goals: ids.map((goalId, position) => ({ ...cycle.goals.find((goal) => goal.id === goalId)!, position })) });
		const next = await this.#try(() => unwrap(api.POST("/v1/cycles/{id}/goals/order", { params: { path: { id: cycle.id } }, body: { ids } })));
		if (next) this.#put(next);
	}

	async createTask(body: CreateTask): Promise<TaskDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws: this.workspaceId } }, body })));
		if (made) this.#putTask(made);
		return made;
	}

	async updateTask(task: TaskDto, change: TaskChange): Promise<TaskDto | null> {
		// Shown at once; the answer (or a reload on failure) settles it.
		this.#putTask({ ...task, ...("status" in change ? { status: change.status! } : {}), ...("plannedOn" in change ? { plannedOn: change.plannedOn ?? null } : {}), ...("cycleId" in change ? { cycleId: change.cycleId ?? null } : {}) });
		const next = await this.#try(() => unwrap(api.PATCH("/v1/tasks/{id}", { params: { path: { id: task.id } }, body: change })));
		if (next) {
			this.#putTask(next);
			if (task.cycleGoalId || next.cycleGoalId) void this.refresh();
		} else void this.refresh();
		return next;
	}

	async removeTask(task: TaskDto): Promise<void> {
		if (await this.#try(() => unwrap(api.DELETE("/v1/tasks/{id}", { params: { path: { id: task.id } } })))) {
			this.tasks = this.tasks.filter((t) => t.id !== task.id);
			this.backlog = this.backlog.filter((t) => t.id !== task.id);
		}
	}
}

/*
 * Plan: a workspace's cycles (made by its schedule, or by hand) and events, their goals per area, phases and points,
 * and tasks — in the cycle around the one picked (the last one folded, the next two), on a board by status, or in
 * the backlog without a cycle. Changes arrive as `plan.changed` on the workspace channel.
 */
import type { CycleDto, Phase, PlanScheduleBody, PlanScheduleView, TaskDto, TaskStatus } from "@yard/shared/contract";
import { addDays as addDay, dayNumber, describe, shortDay, spanLength } from "@yard/shared/plan";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

type CreateTask = { title: string; body?: string; status?: TaskStatus; assigneeId?: string | null; cycleId?: string | null; cycleGoalId?: string | null };
type TaskChange = Partial<{ title: string; body: string | null; status: TaskStatus; assigneeId: string | null; cycleId: string | null; cycleGoalId: string | null; dueOn: string | null; containerId: string | null; position: number }>;

export const addDays = addDay;
export const today = (): string => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** "Nov 30 – Dec 13", or "Nov 16 – 29" within a month. */
export function range(startsOn: string, endsOn: string): string {
	return startsOn.slice(0, 7) === endsOn.slice(0, 7) ? `${shortDay(startsOn)} – ${Number(endsOn.slice(8))}` : `${shortDay(startsOn)} – ${shortDay(endsOn)}`;
}

/** "day 7 of 14" while it runs; null before or after. */
export function dayOf(cycle: Pick<CycleDto, "startsOn" | "endsOn">, now: string = today()): string | null {
	if (now < cycle.startsOn || now > cycle.endsOn) return null;
	return `day ${dayNumber(now) - dayNumber(cycle.startsOn) + 1} of ${spanLength(cycle)}`;
}

/** The cycle running today, else the next one, else the latest. */
export function currentCycle(cycles: CycleDto[], now: string = today()): CycleDto | null {
	const running = cycles.find((c) => c.kind === "cycle" && c.startsOn <= now && now <= c.endsOn);
	if (running) return running;
	const next = cycles.filter((c) => c.kind === "cycle" && c.startsOn > now).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
	return next ?? cycles[0] ?? null;
}

/** Around a cycle: the one before it (folded), it, and the two after it. Events stand alone. */
export function cycleWindow(cycles: CycleDto[], id: string | null): { past: CycleDto | null; current: CycleDto | null; next: CycleDto[] } {
	const current = cycles.find((c) => c.id === id) ?? null;
	if (!current || current.kind === "event") return { past: null, current, next: [] };
	const sorted = cycles.filter((c) => c.kind === "cycle").sort((a, b) => a.startsOn.localeCompare(b.startsOn));
	const at = sorted.findIndex((c) => c.id === current.id);
	return { past: sorted[at - 1] ?? null, current, next: sorted.slice(at + 1, at + 3) };
}

/** The cycle before and after one, for ‹ and ›. */
export function neighbours(cycles: CycleDto[], id: string | null): { prev: CycleDto | null; next: CycleDto | null } {
	const sorted = cycles.filter((c) => c.kind === "cycle").sort((a, b) => a.startsOn.localeCompare(b.startsOn));
	const at = sorted.findIndex((c) => c.id === id);
	if (at < 0) return { prev: null, next: null };
	return { prev: sorted[at - 1] ?? null, next: sorted[at + 1] ?? null };
}

export interface BarPhase {
	phase: Phase;
	/** Percent of the cycle, from its start. */
	left: number;
	width: number;
	past: boolean;
}
export interface BarPoint {
	phase: Phase;
	left: number;
	past: boolean;
	/** Points close together go on a second row. */
	row: 0 | 1;
}

/** Where phases, points and today sit on a cycle's bar, in percent of the cycle. */
export function barOf(cycle: Pick<CycleDto, "startsOn" | "endsOn" | "phases">, now: string = today()): { phases: BarPhase[]; points: BarPoint[]; today: number | null } {
	const length = spanLength(cycle);
	const start = dayNumber(cycle.startsOn);
	const at = (day: string) => Math.min(Math.max(dayNumber(day) - start, 0), length);
	const pct = (days: number) => (100 * days) / length;
	const phases = cycle.phases
		.filter((p) => p.kind === "phase")
		.sort((a, b) => a.from.localeCompare(b.from))
		.map((phase) => ({ phase, left: pct(at(phase.from)), width: pct(Math.max(at(phase.to ?? phase.from) + 1 - at(phase.from), 1)), past: (phase.to ?? phase.from) < now }));
	let lastLeft = -100;
	let lastRow: 0 | 1 = 1;
	const points = cycle.phases
		.filter((p) => p.kind === "point")
		.sort((a, b) => a.from.localeCompare(b.from) || (a.at ?? "").localeCompare(b.at ?? ""))
		.map((phase) => {
			const left = pct(at(phase.from) + 0.5);
			const row: 0 | 1 = left - lastLeft < 14 && lastRow === 0 ? 1 : 0;
			lastLeft = left;
			lastRow = row;
			return { phase, left, past: phase.from < now, row };
		});
	const running = now >= cycle.startsOn && now <= cycle.endsOn;
	return { phases, points, today: running ? pct(at(now) + 0.5) : null };
}

/** "Dec 10, 15:00" */
export const pointWhen = (p: Phase): string => (p.at ? `${shortDay(p.from)}, ${p.at}` : shortDay(p.from));

export interface CycleStats {
	done: number;
	all: number;
	doing: number;
	review: number;
	rolled: number;
}
export function statsOf(tasks: TaskDto[]): CycleStats {
	const live = tasks.filter((t) => t.status !== "dropped");
	return { done: live.filter((t) => t.status === "done").length, all: live.length, doing: live.filter((t) => t.status === "doing").length, review: live.filter((t) => t.status === "review").length, rolled: live.filter((t) => t.rolledFrom).length };
}
/** "3 doing · 1 in review · 3 rolled over" */
export function statsLine(stats: CycleStats): string {
	return [stats.doing && `${stats.doing} doing`, stats.review && `${stats.review} in review`, stats.rolled && `${stats.rolled} rolled over`].filter(Boolean).join(" · ");
}

export interface TaskFilter {
	mine: boolean;
	goalId: string | null;
	assigneeId: string | null;
	query: string;
}
export const NO_FILTER: TaskFilter = { mine: false, goalId: null, assigneeId: null, query: "" };
export function filterTasks(tasks: TaskDto[], filter: TaskFilter, me: string): TaskDto[] {
	const q = filter.query.trim().toLowerCase();
	return tasks.filter(
		(t) =>
			t.status !== "dropped" &&
			(!filter.mine || t.assignee?.id === me) &&
			(!filter.assigneeId || t.assignee?.id === filter.assigneeId) &&
			(!filter.goalId || t.cycleGoalId === filter.goalId) &&
			(!q || t.title.toLowerCase().includes(q) || t.ref.toLowerCase() === q),
	);
}

/** "From 23" (or the cycle's name, when it has no number). */
export const fromLabel = (task: TaskDto): string | null => (task.rolledFrom ? `From ${task.rolledFrom.number ?? task.rolledFrom.name}` : null);

export const STATUS_LABEL: Record<TaskStatus, string> = { todo: "To do", doing: "Doing", review: "In review", done: "Done", dropped: "Dropped" };
export const BOARD: TaskStatus[] = ["todo", "doing", "review", "done"];

/** A schedule as the form edits it: every field there, whichever cadence is picked. */
export interface ScheduleDraft {
	choice: "weekly" | "biweekly" | "monthly_date" | "monthly_weekday" | "custom";
	weekday: number;
	monthDay: number;
	nth: 1 | 2 | 3 | 4 | -1;
	every: number;
	unit: "weeks" | "months";
	anchorOn: string;
}

export function draftOf(view: PlanScheduleView | null, now: string = today()): ScheduleDraft {
	const base: ScheduleDraft = { choice: "biweekly", weekday: 1, monthDay: 1, nth: 1, every: 3, unit: "weeks", anchorOn: nextWeekday(now, 1) };
	const rule = view?.schedule?.rule;
	if (!rule) return base;
	const out = { ...base, anchorOn: rule.anchorOn, weekday: rule.weekday ?? 1, monthDay: rule.monthDay ?? 1, nth: (rule.nth ?? 1) as ScheduleDraft["nth"], every: rule.every };
	if (rule.cadence === "weekly") return { ...out, choice: rule.every === 1 ? "weekly" : rule.every === 2 ? "biweekly" : "custom", unit: "weeks" };
	if (rule.every !== 1) return { ...out, choice: "custom", unit: "months" };
	return { ...out, choice: rule.cadence };
}

/** The first `weekday` (1 Monday … 7 Sunday) on or after a day. */
export function nextWeekday(day: string, weekday: number): string {
	const now = ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
	return addDays(day, (weekday - now + 7) % 7);
}

export function ruleOf(draft: ScheduleDraft): PlanScheduleBody["rule"] {
	const none = { weekday: null, monthDay: null, nth: null };
	switch (draft.choice) {
		case "weekly":
			return { ...none, cadence: "weekly", every: 1, weekday: draft.weekday, anchorOn: draft.anchorOn };
		case "biweekly":
			return { ...none, cadence: "weekly", every: 2, weekday: draft.weekday, anchorOn: draft.anchorOn };
		case "monthly_date":
			return { ...none, cadence: "monthly_date", every: 1, monthDay: draft.monthDay, anchorOn: draft.anchorOn };
		case "monthly_weekday":
			return { ...none, cadence: "monthly_weekday", every: 1, weekday: draft.weekday, nth: draft.nth, anchorOn: draft.anchorOn };
		case "custom":
			return draft.unit === "weeks" ? { ...none, cadence: "weekly", every: draft.every, weekday: draft.weekday, anchorOn: draft.anchorOn } : { ...none, cadence: "monthly_date", every: draft.every, monthDay: draft.monthDay, anchorOn: draft.anchorOn };
	}
}

export const scheduleSummary = (draft: ScheduleDraft): string => describe(ruleOf(draft));

export class PlanState {
	cycles = $state<CycleDto[]>([]);
	archived = $state<CycleDto[]>([]);
	/** Tasks of the cycles on screen, by cycle id. */
	byCycle = $state<Record<string, TaskDto[]>>({});
	backlog = $state<TaskDto[]>([]);
	schedule = $state<PlanScheduleView | null>(null);
	cycleId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly cycle = $derived<CycleDto | null>([...this.cycles, ...this.archived].find((c) => c.id === this.cycleId) ?? null);
	readonly window = $derived(cycleWindow([...this.cycles, ...this.archived], this.cycleId));
	/** The picked cycle's tasks. */
	readonly tasks = $derived<TaskDto[]>(this.cycleId ? (this.byCycle[this.cycleId] ?? []) : []);

	constructor(readonly workspaceId: string) {}

	start(): () => void {
		hub.start();
		return hub.subscribe(`ws:${this.workspaceId}`, (event) => event.name === "plan.changed" && void this.refresh(), { onReady: () => void this.refresh() });
	}

	async load(): Promise<void> {
		await this.#try(async () => {
			const ws = this.workspaceId;
			const [open, old, schedule] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws } } })),
				unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws }, query: { archived: "true" } } })),
				unwrap(api.GET("/v1/workspaces/{ws}/plan-schedule", { params: { path: { ws } } })),
			]);
			this.cycles = open.cycles;
			this.archived = old.cycles;
			this.schedule = schedule;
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

	/** The tasks of the picked cycle and the cycles around it, and the backlog. */
	async loadTasks(): Promise<void> {
		const ws = this.workspaceId;
		const { past, current, next } = this.window;
		const ids = [past, current, ...next].filter((c): c is CycleDto => !!c).map((c) => c.id);
		const [lists, backlog] = await Promise.all([
			Promise.all(ids.map((cycle) => unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws }, query: { cycle } } })))),
			unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws }, query: { backlog: "true" } } })),
		]);
		this.byCycle = Object.fromEntries(ids.map((id, i) => [id, lists[i]!.tasks]));
		this.backlog = backlog.tasks;
	}

	tasksOf(cycleId: string): TaskDto[] {
		return this.byCycle[cycleId] ?? [];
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
		const next: Record<string, TaskDto[]> = {};
		for (const [id, list] of Object.entries(this.byCycle)) next[id] = drop(list);
		this.backlog = drop(this.backlog);
		if (!task.cycleId) this.backlog = [...this.backlog, task];
		else if (next[task.cycleId]) next[task.cycleId] = [...next[task.cycleId]!, task].sort((a, b) => a.position - b.position || a.number - b.number);
		this.byCycle = next;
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


	async saveSchedule(body: PlanScheduleBody): Promise<boolean> {
		const saved = await this.#try(() => unwrap(api.PUT("/v1/workspaces/{ws}/plan-schedule", { params: { path: { ws: this.workspaceId } }, body })));
		if (!saved) return false;
		this.schedule = saved;
		this.cycleId = null;
		await this.load();
		return true;
	}

	async undoRollover(fromId: string): Promise<void> {
		if (await this.#try(() => unwrap(api.POST("/v1/cycles/{id}/rollover/undo", { params: { path: { id: fromId } } })))) await this.refresh();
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

	async updateCycle(id: string, body: Partial<{ name: string; startsOn: string; endsOn: string; phases: Phase[]; saveAsTemplate: boolean; archived: boolean }>): Promise<boolean> {
		const next = await this.#try(() => unwrap(api.PATCH("/v1/cycles/{id}", { params: { path: { id } }, body })));
		if (next) this.#put(next);
		if (next && body.saveAsTemplate) this.schedule = await this.#try(() => unwrap(api.GET("/v1/workspaces/{ws}/plan-schedule", { params: { path: { ws: this.workspaceId } } })));
		return !!next;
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

	async createTask(body: CreateTask): Promise<TaskDto | null> {
		const made = await this.#try(() => unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws: this.workspaceId } }, body })));
		if (made) this.#putTask(made);
		return made;
	}

	async updateTask(task: TaskDto, change: TaskChange): Promise<TaskDto | null> {
		// Shown at once; the answer (or a reload on failure) settles it.
		const moves = "cycleId" in change && change.cycleId !== task.cycleId;
		this.#putTask({ ...task, ...("status" in change ? { status: change.status! } : {}), ...(moves ? { cycleId: change.cycleId ?? null, rolledFrom: null } : {}) });
		const next = await this.#try(() => unwrap(api.PATCH("/v1/tasks/{id}", { params: { path: { id: task.id } }, body: change })));
		if (next) {
			this.#putTask(next);
			if (task.cycleGoalId || next.cycleGoalId || moves) void this.refresh();
		} else void this.refresh();
		return next;
	}

	/** A drop: into a cycle (or the backlog with null), and on the board into a status. */
	moveTask(task: TaskDto, to: { cycleId?: string | null; status?: TaskStatus }): Promise<TaskDto | null> | null {
		const change: TaskChange = {};
		if (to.cycleId !== undefined && to.cycleId !== task.cycleId) change.cycleId = to.cycleId;
		if (to.status && to.status !== task.status) change.status = to.status;
		return Object.keys(change).length ? this.updateTask(task, change) : null;
	}

	async removeTask(task: TaskDto): Promise<void> {
		if (await this.#try(() => unwrap(api.DELETE("/v1/tasks/{id}", { params: { path: { id: task.id } } })))) {
			const next: Record<string, TaskDto[]> = {};
			for (const [id, list] of Object.entries(this.byCycle)) next[id] = list.filter((t) => t.id !== task.id);
			this.byCycle = next;
			this.backlog = this.backlog.filter((t) => t.id !== task.id);
		}
	}
}

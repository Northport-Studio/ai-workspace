/**
 * Cycles (W23), what the plan mod's pages become once it folds into Items. A cycle is the plan's
 * (`/workspaces/{ws}/cycles`); its items are the project's items whose milestone is the cycle (`milestone:<id>`), the
 * way the import (`POST /projects/{project}/items/import` with `cycle`) files them. `backlog` is what is open and in
 * no cycle (`milestone:none is:open`), the view's last section. The w7-items page mounts `CyclesView.svelte` with it as a builtin view.
 */
import type { CycleDto, CycleList, ItemList, ItemQuery, ItemSummary } from "@yard/shared/contract";

export type CyclePhase = "current" | "upcoming" | "past";

export interface CyclesDeps {
	cycles(project: string): Promise<CycleList>;
	items(project: string, query: ItemQuery): Promise<ItemList>;
}

export interface CycleRow {
	cycle: CycleDto;
	phase: CyclePhase;
	items: ItemSummary[];
	done: number;
	/** 0 to 1: the cycle's items that are done. */
	progress: number;
}

export const BACKLOG_QUERY = "milestone:none is:open";
export const cycleQuery = (id: string): string => `milestone:${id}`;

/** Where a cycle is against today (`YYYY-MM-DD`). */
export function phaseOf(cycle: Pick<CycleDto, "startsOn" | "endsOn">, today: string): CyclePhase {
	if (cycle.endsOn < today) return "past";
	if (cycle.startsOn > today) return "upcoming";
	return "current";
}

const PHASE_ORDER: Record<CyclePhase, number> = { current: 0, upcoming: 1, past: 2 };

/** The cycles in reading order: the running one, the next ones soonest first, then the past ones latest first. */
export function cycleRows(cycles: readonly CycleDto[], items: ReadonlyMap<string, ItemSummary[]>, today: string): CycleRow[] {
	return cycles
		.filter((cycle) => cycle.kind === "cycle")
		.map((cycle) => {
			const own = items.get(cycle.id) ?? [];
			const done = own.filter((item) => item.status === "done").length;
			return { cycle, phase: phaseOf(cycle, today), items: own, done, progress: own.length ? done / own.length : 0 };
		})
		.sort((a, b) => PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] || (a.phase === "past" ? b.cycle.startsOn.localeCompare(a.cycle.startsOn) : a.cycle.startsOn.localeCompare(b.cycle.startsOn)));
}

export const todayOf = (now = new Date()): string => now.toISOString().slice(0, 10);

export class CyclesState {
	cycles = $state.raw<CycleDto[]>([]);
	items = $state.raw<Map<string, ItemSummary[]>>(new Map());
	backlog = $state.raw<ItemSummary[]>([]);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		private readonly deps: CyclesDeps,
		private readonly today: () => string = () => todayOf(),
	) {}

	get rows(): CycleRow[] {
		return cycleRows(this.cycles, this.items, this.today());
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const [{ cycles }, backlog] = await Promise.all([this.deps.cycles(project), this.deps.items(project, { q: BACKLOG_QUERY, group: "none", sort: "priority", dir: "desc", limit: 200 })]);
			const own = await Promise.all(
				cycles
					.filter((cycle) => cycle.kind === "cycle")
					.map(async (cycle) => [cycle.id, (await this.deps.items(project, { q: cycleQuery(cycle.id), group: "none", sort: "priority", dir: "desc", limit: 200 })).items] as const),
			);
			if (seq !== this.#seq) return;
			this.cycles = cycles;
			this.items = new Map(own);
			this.backlog = backlog.items;
			this.loaded = true;
		} catch (err) {
			if (seq === this.#seq) this.error = err instanceof Error ? err.message : String(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}
}

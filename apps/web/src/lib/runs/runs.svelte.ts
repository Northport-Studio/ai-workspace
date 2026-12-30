/**
 * The Runs overview (W41, `/[org]/[scope]/runs`): the range and kind filters, the KPI tiles (`KpisState`), the recent
 * runs, the machines, the failure diagnoses, the person's pins and the saved runs views. Made by the route's page, it
 * follows `run.started` / `run.ended` on the org's channel and reads again, a little after a burst.
 */
import type { MachineRow, Pin, Run, RunKind, SavedView } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { diagnosed, filterKinds, KIND_LABEL, periodOf, viewQueryOf, type RangeDays, type TileId } from "./kpis.ts";
import { KpisState } from "./kpis.svelte.ts";
import type { RunsApi } from "./runs-api.ts";

export interface OverviewArgs {
	org: string | null;
	project: string | null;
	days: RangeDays;
	kinds: readonly RunKind[];
}

const RECENT = 12;

export class RunsOverview {
	runs = $state.raw<Run[]>([]);
	machines = $state.raw<MachineRow[]>([]);
	views = $state.raw<SavedView[]>([]);
	pins = $state.raw<Pin[]>([]);
	/** Diagnoses dismissed on this visit. */
	dismissed = $state.raw<ReadonlySet<string>>(new Set());
	/** The tile that filters the recent runs, if one was clicked. */
	tile = $state<TileId | null>(null);
	/** The day the chart's bar or the table's row picked: the recent runs show that day's. */
	day = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	updatedAt = $state<number | null>(null);
	readonly kpis: KpisState;
	#seq = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly http: RunsApi,
		private readonly args: () => OverviewArgs,
		private readonly now: () => Date = () => new Date(),
	) {
		this.kpis = new KpisState(http, args, now);
	}

	/** The kinds the recent runs show: a tile's kind, else the filter's. */
	readonly shownKinds: RunKind[] = $derived.by(() => {
		const kind = this.tile ? this.kpis.tiles.find((t) => t.id === this.tile)?.kind : null;
		return kind ? [kind] : [...this.args().kinds];
	});

	readonly recent: Run[] = $derived.by(() => {
		const runs = filterKinds(this.runs, this.shownKinds);
		const day = this.day;
		return (day ? runs.filter((r) => (r.startedAt ?? r.queuedAt ?? "").startsWith(day)) : runs).slice(0, RECENT);
	});

	readonly alerts: Run[] = $derived(diagnosed(this.runs, this.dismissed).slice(0, 3));

	/** "Agent runs, Tests" or "All kinds". */
	readonly kindLabel: string = $derived.by(() => (this.args().kinds.length ? this.args().kinds.map((k) => KIND_LABEL[k]).join(", ") : "All kinds"));

	async load(): Promise<void> {
		const { org, project, days } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		const query = { ...periodOf(days, this.now()), ...(project ? { project } : {}), limit: 100 };
		const [runs, machines, views, pins] = await Promise.allSettled([
			this.http.runs(org, query),
			this.http.machines(org),
			this.http.views(org, project),
			this.http.pins(org),
			this.kpis.load(),
		]);
		if (seq !== this.#seq) return;
		if (runs.status === "fulfilled") {
			this.runs = runs.value.runs;
			this.error = null;
		} else this.error = errorText(runs.reason);
		if (machines.status === "fulfilled") this.machines = machines.value;
		if (views.status === "fulfilled") this.views = views.value;
		if (pins.status === "fulfilled") this.pins = [...pins.value].sort((a, b) => a.position - b.position);
		this.loaded = true;
		this.updatedAt = this.now().getTime();
	}

	/** Follows the org's runs; returns the stop. */
	watch(orgId: string): () => void {
		const off = subscribeTopic("org", orgId, ["run.started", "run.ended"], () => this.#soon(), { onReady: () => this.#soon() });
		return () => {
			off();
			if (this.#timer) clearTimeout(this.#timer);
		};
	}

	#soon(): void {
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, 800);
	}

	pickTile(id: TileId): void {
		this.tile = this.tile === id ? null : id;
	}

	pickDay(day: string | null): void {
		this.day = this.day === day ? null : day;
	}

	/** Clears the tile's and the day's filters. */
	showAll(): void {
		this.tile = null;
		this.day = null;
	}

	dismiss(runId: string): void {
		this.dismissed = new Set([...this.dismissed, runId]);
	}

	/** The CSV of the range and filters. */
	exportUrl(): string | null {
		const { org, project, days, kinds } = this.args();
		if (!org) return null;
		return this.http.exportUrl(org, { ...periodOf(days, this.now()), ...(project ? { project } : {}), ...(kinds.length === 1 ? { kind: kinds[0] } : {}) });
	}

	/** Saves the range and kinds as a runs view: starred ("Save as view") or in the sidebar ("Pin to sidebar"). */
	async save(name: string, sidebar: boolean): Promise<SavedView | null> {
		const { org, project, days, kinds } = this.args();
		if (!org) return null;
		const view = await this.http.saveView(org, {
			name,
			app: "runs",
			layout: "dashboard",
			ownerKind: "user",
			projectId: project,
			query: { q: viewQueryOf(days, kinds), group: null, sort: null, dir: "desc", columns: [], boardColumns: [] },
			starred: !sidebar,
			pinnedToSidebar: sidebar,
		});
		this.views = [...this.views.filter((v) => v.id !== view.id), view];
		return view;
	}
}

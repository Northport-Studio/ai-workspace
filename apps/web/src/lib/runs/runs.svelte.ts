/**
 * The Runs overview (W41, `/[org]/[scope]/runs`): the range and kind filters, the KPI tiles (`KpisState`), the recent
 * runs, the machines, the failure diagnoses and the saved runs views. Made by the route's page, it
 * follows `run.started` / `run.ended` on the org's channel and reads again, a little after a burst.
 */
import type { MachineRow, Run, RunKind, RunKpis, RunMinutes, RunStatus, SavedView } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { diagnosed, filterKinds, KIND_LABEL, periodOf, quietSpans, todayOf, viewQueryOf, type RangeDays, type TileId } from "./kpis.ts";
import { KpisState } from "./kpis.svelte.ts";
import type { MachineLoad, RunsApi } from "./runs-api.ts";

export interface OverviewArgs {
	org: string | null;
	project: string | null;
	days: RangeDays;
	kinds: readonly RunKind[];
	/** `?where=`: a machine's id, or `web`; the runs, tiles and chart are of the runs there. */
	where?: string | null;
	/** `?status=`: the recent runs show only these. */
	status?: RunStatus | null;
	/** An org admin: the Machines card reads the web runners' minutes. */
	admin?: boolean;
}

const RECENT = 12;

/** What the page showed of one range and place, for the next time it is opened. */
interface Shown {
	runs: Run[];
	complete: boolean;
	machines: MachineRow[];
	views: SavedView[];
	kpis: RunKpis | null;
}

export class RunsOverview {
	runs = $state.raw<Run[]>([]);
	machines = $state.raw<MachineRow[]>([]);
	views = $state.raw<SavedView[]>([]);

	/** Diagnoses dismissed on this visit. */
	dismissed = $state.raw<ReadonlySet<string>>(new Set());
	/** The tile that filters the recent runs, if one was clicked. */
	tile = $state<TileId | null>(null);
	/** The day the chart's bar or the table's row picked: the recent runs show that day's. */
	day = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	updatedAt = $state<number | null>(null);
	/** Machine id → CPU and memory, for the online machines whose runner says. */
	loads = $state.raw<ReadonlyMap<string, MachineLoad>>(new Map());
	/** The web runners' minutes this month; null when not read (not an admin, or it failed). */
	minutes = $state.raw<RunMinutes | null>(null);
	/** Every run of the range was read (no older page): counts of `runs` are the range's. */
	complete = $state(false);
	/** View all: the recent runs show every one read, not the first twelve. */
	expanded = $state(false);
	readonly kpis: KpisState;
	#seq = 0;
	/** The range and place on screen (`recall`'s key). */
	#shown = "";
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly http: RunsApi,
		private readonly args: () => OverviewArgs,
		private readonly now: () => Date = () => new Date(),
		/** Starts from what this range showed last time (`recall`): on in the app. */
		private readonly keep = false,
	) {
		this.kpis = new KpisState(http, args, now);
	}

	/** The kinds the recent runs show: a tile's kind, else the filter's. */
	readonly shownKinds: RunKind[] = $derived.by(() => {
		const kind = this.tile ? this.kpis.tiles.find((t) => t.id === this.tile)?.kind : null;
		return kind ? [kind] : [...this.args().kinds];
	});

	/** The recent runs before the twelve are cut: the kind, the day and `?status=`. */
	readonly matching: Run[] = $derived.by(() => {
		const runs = filterKinds(this.runs, this.shownKinds);
		const day = this.day;
		const status = this.args().status;
		return runs.filter((r) => (!day || (r.startedAt ?? r.queuedAt ?? "").startsWith(day)) && (!status || r.status === status));
	});

	readonly recent: Run[] = $derived(this.expanded ? this.matching : this.matching.slice(0, RECENT));

	/** More runs match than the twelve shown. */
	readonly more: boolean = $derived(this.matching.length > RECENT);

	/** "· 2 running" in the Recent runs head. */
	readonly running: number = $derived(this.runs.filter((r) => r.status === "running").length);

	/** The chart's notes: stretches with no runs. */
	readonly quiet = $derived.by(() => quietSpans(this.kpis.days, todayOf(this.now())));

	readonly alerts: Run[] = $derived(diagnosed(this.runs, this.dismissed).slice(0, 3));

	/** "Agent runs, Tests" or "All kinds". */
	readonly kindLabel: string = $derived.by(() => (this.args().kinds.length ? this.args().kinds.map((k) => KIND_LABEL[k]).join(", ") : "All kinds"));

	async load(): Promise<void> {
		const { org, project, days, where, admin } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		const key = `runs-overview:${org}|${project}|${days}|${where}`;
		const before = this.keep && key !== this.#shown ? recall<Shown>(key) : undefined;
		if (before) [this.runs, this.complete, this.machines, this.views, this.kpis.answer, this.kpis.loaded, this.loaded] = [before.runs, before.complete, before.machines, before.views, before.kpis, true, true];
		this.#shown = key;
		const query = { ...periodOf(days, this.now()), ...(project ? { project } : {}), ...(where ? { machine: where } : {}), limit: 100 };
		const [runs, machines, views, , minutes] = await Promise.allSettled([
			this.http.runs(org, query),
			this.http.machines(org),
			this.http.views(org, project),
			this.kpis.load(),
			admin && this.http.minutes ? this.http.minutes(org) : Promise.resolve(null),
		]);
		if (seq !== this.#seq) return;
		this.minutes = minutes.status === "fulfilled" ? minutes.value : null;
		if (machines.status === "fulfilled") void this.#loads(org, machines.value, seq);
		if (runs.status === "fulfilled") {
			this.runs = runs.value.runs;
			this.complete = runs.value.nextBefore === null || runs.value.nextBefore === undefined;
			this.error = null;
		} else this.error = errorText(runs.reason);
		if (machines.status === "fulfilled") this.machines = machines.value;
		if (views.status === "fulfilled") this.views = views.value;
		this.loaded = true;
		if (this.keep && !this.error) remember(key, { runs: this.runs, complete: this.complete, machines: this.machines, views: this.views, kpis: this.kpis.answer } satisfies Shown);
		this.updatedAt = this.now().getTime();
	}

	/** CPU and memory of the online machines the card shows; a machine whose runner does not answer keeps its disk. */
	async #loads(org: string, machines: readonly MachineRow[], seq: number): Promise<void> {
		const read = this.http.load;
		if (!read) return;
		const online = machines.filter((m) => m.online && m.kind !== "phone").slice(0, 5);
		const got = await Promise.allSettled(online.map((m) => read(org, m)));
		if (seq !== this.#seq) return;
		const loads = new Map<string, MachineLoad>();
		got.forEach((g, i) => {
			if (g.status === "fulfilled" && g.value) loads.set(online[i]!.id, g.value);
		});
		this.loads = loads;
	}

	/** Follows the org's runs; returns the stop. */
	watch(orgId: string): () => void {
		// The channel opening the first time says nothing new: the page reads on its own. Opening again, it missed some.
		let opened = false;
		const onReady = () => {
			if (opened) this.#soon();
			opened = true;
		};
		const off = subscribeTopic("org", orgId, ["run.started", "run.ended"], () => this.#soon(), { onReady });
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

	/** View all / Show fewer on the recent runs. */
	toggleExpanded(): void {
		this.expanded = !this.expanded;
	}

	dismiss(runId: string): void {
		this.dismissed = new Set([...this.dismissed, runId]);
	}

	/** The CSV of the range and filters. */
	exportUrl(): string | null {
		const { org, project, days, kinds, where } = this.args();
		if (!org) return null;
		return this.http.exportUrl(org, { ...periodOf(days, this.now()), ...(project ? { project } : {}), ...(where ? { machine: where } : {}), ...(kinds.length === 1 ? { kind: kinds[0] } : {}) });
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

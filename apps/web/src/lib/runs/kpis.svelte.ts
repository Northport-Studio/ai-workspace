/**
 * The Runs overview's KPIs (W41): one read of `/v1/orgs/{org}/runs/kpis` per tile (every kind or the one chosen, agent
 * runs, deploys, tests) over the range against the period before it. Agent runs also feed "Agent runs per day".
 */
import type { RunKind } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { dayRows, periodOf, tilesOf, todayOf, type DayRow, type Tile, type TileKpis } from "./kpis.ts";
import type { RunsApi } from "./runs-api.ts";

export interface KpiArgs {
	org: string | null;
	project: string | null;
	days: number;
	/** The kinds chosen in the filter; exactly one narrows the median tile to it. */
	kinds: readonly RunKind[];
	/** "Runs on": a machine's id, `web`, or null for anywhere. */
	where?: string | null;
}

const EMPTY: TileKpis = { all: null, agent: null, deploy: null, test: null };

export class KpisState {
	kpis = $state.raw<TileKpis>(EMPTY);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly read: Pick<RunsApi, "kpis">,
		private readonly args: () => KpiArgs,
		private readonly now: () => Date = () => new Date(),
	) {}

	readonly tiles: Tile[] = $derived(tilesOf(this.kpis));
	readonly days: DayRow[] = $derived.by(() => (this.kpis.agent ? dayRows(this.kpis.agent.series, todayOf(this.now())) : []));

	async load(): Promise<void> {
		const { org, project, days, kinds, where } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		this.loading = true;
		const base = { ...periodOf(days, this.now()), ...(project ? { project } : {}), ...(where ? { machine: where } : {}) };
		try {
			const [all, agent, deploy, test] = await Promise.all([
				this.read.kpis(org, kinds.length === 1 ? { ...base, kind: kinds[0] } : base),
				this.read.kpis(org, { ...base, kind: "agent" }),
				this.read.kpis(org, { ...base, kind: "deploy" }),
				this.read.kpis(org, { ...base, kind: "test" }),
			]);
			if (seq !== this.#seq) return;
			this.kpis = { all, agent, deploy, test };
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}
}

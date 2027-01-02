/**
 * The Runs overview's KPIs (W41): one read of `/v1/orgs/{org}/runs/kpis` over the range against the period before it,
 * with every kind's own numbers in it, so the tiles and the kind filter ask nothing more. Agent runs also feed "Agent
 * runs per day".
 */
import type { RunKind, RunKpis } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { dayRows, kindPart, periodOf, tilesOf, todayOf, type DayRow, type Tile, type TileKpis } from "./kpis.ts";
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
	/** The last answer: every kind's runs. */
	answer = $state.raw<RunKpis | null>(null);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly read: Pick<RunsApi, "kpis">,
		private readonly args: () => KpiArgs,
		private readonly now: () => Date = () => new Date(),
	) {}

	readonly kpis: TileKpis = $derived.by(() => {
		const k = this.answer;
		if (!k) return EMPTY;
		const { kinds } = this.args();
		return { all: kinds.length === 1 ? kindPart(k, kinds[0]!) : k, agent: kindPart(k, "agent"), deploy: kindPart(k, "deploy"), test: kindPart(k, "test") };
	});
	readonly tiles: Tile[] = $derived(tilesOf(this.kpis));
	readonly days: DayRow[] = $derived.by(() => (this.kpis.agent ? dayRows(this.kpis.agent.series, todayOf(this.now())) : []));

	async load(): Promise<void> {
		const { org, project, days, where } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		this.loading = true;
		const base = { ...periodOf(days, this.now()), ...(project ? { project } : {}), ...(where ? { machine: where } : {}) };
		try {
			const answer = await this.read.kpis(org, base);
			if (seq !== this.#seq) return;
			this.answer = answer;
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

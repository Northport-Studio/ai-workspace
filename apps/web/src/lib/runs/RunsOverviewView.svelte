<script lang="ts">
	/*
	 * The Runs overview's body (W41): the filter row (7 / 30 / 90 days and their dates, Kind, Runs on, + Filter for a
	 * status, the saved views), failure diagnoses, the KPI tiles, "Agent runs per day" (Chart / Table, quiet stretches
	 * noted), recent runs (how many are running, View all), the Machines card (CPU and memory, the web runners'
	 * minutes) and the Pinned card. The page makes `RunsOverview` and owns the address; this draws it and says what was asked.
	 */
	import type { MachineRow, Run, RunDiagnosis, RunKind, RunStatus, SavedView } from "@yard/shared/contract";
	import { Alert, Button, DiagnosisAlert, EmptyState, Icon, KpiTile, MachineMeter, Menu, MenuDivider, MenuItem, PinsCard, RunsChart, RunsTable, Segmented, type ContextMenuItem, type PinnedRow, type RunsTableRow } from "@yard/shared/ui";
	import { diskGauge, KIND_LABEL, KINDS, loadGauge, RANGES, rangeLabel, runRow, type RangeDays } from "./kpis.ts";
	import type { RunsOverview } from "./runs.svelte.ts";

	/** The statuses + Filter offers, in its menu's order. */
	const STATUSES: { value: RunStatus; label: string }[] = [
		{ value: "running", label: "Running" },
		{ value: "failed", label: "Failed" },
		{ value: "succeeded", label: "Succeeded" },
		{ value: "queued", label: "Queued" },
		{ value: "cancelled", label: "Cancelled" },
	];

	interface Props {
		overview: RunsOverview;
		days: RangeDays;
		kinds: readonly RunKind[];
		mode: "chart" | "table";
		/** Project id → key, for the Project column. */
		projects: ReadonlyMap<string, string>;
		pins: PinnedRow[];
		/** Where Manage on the Machines card goes. */
		machinesHref: string;
		phone?: boolean;
		now: Date;
		onrange: (days: RangeDays) => void;
		onkinds: (kinds: RunKind[]) => void;
		/** `?where=`: a machine's id, or `web`; null is anywhere. */
		where?: string | null;
		onwhere?: (where: string | null) => void;
		/** `?status=`: the recent runs of one status. */
		status?: RunStatus | null;
		onstatus?: (status: RunStatus | null) => void;
		onmode: (mode: "chart" | "table") => void;
		onview: (view: SavedView) => void;
		onunpin?: (row: PinnedRow) => void;
		onmovepin?: (id: string, to: number) => void;
		/** Where a run's row leads, and what it is attached to (`runLinks`). */
		linksOf?: (run: Run) => Pick<RunsTableRow, "href" | "runHref" | "about">;
		/** A run's right-click menu. */
		menuOf?: (run: Run) => ContextMenuItem[];
		onmenu?: (id: string, run: Run) => void;
		/** A run's page, for a diagnosis's Open run. */
		runHref?: (runId: string) => string;
		/** Applies a diagnosis's fix (W42); `fixBusy` says which fix a run is applying. */
		onfix?: (run: Run, fix: RunDiagnosis["fixes"][number]) => void;
		fixBusy?: (runId: string) => "wake" | "retry_on" | "retry" | null;
		/** Puts a question about the run in Ask; the person sends it. */
		onexplain?: (run: Run, label: string) => void;
		/** Puts "Summarise this week" in Ask with the week's numbers. */
		onsummarise?: () => void;
	}

	let { overview, days, kinds, mode, projects, pins, machinesHref, phone = false, now, onrange, onkinds, where = null, onwhere, status = null, onstatus, onmode, onview, onunpin, onmovepin, linksOf, menuOf, onmenu, runHref, onfix, fixBusy, onexplain, onsummarise }: Props = $props();

	let kindAnchor = $state<HTMLElement | null>(null); // ui-state: the Kind menu's anchor, open while set
	let whereAnchor = $state<HTMLElement | null>(null); // ui-state: the Runs on menu's anchor, open while set
	let statusAnchor = $state<HTMLElement | null>(null); // ui-state: the + Filter menu's anchor, open while set
	let selected = $state<string | null>(null); // ui-state: the run row chosen

	const machineFacts = $derived(new Map(overview.machines.map((m) => [m.id, { name: m.name, online: m.online }])));
	// A row is a link to the run's page when the page gives the address.
	const rows = $derived(overview.recent.map((r) => ({ ...runRow(r, { projects, machines: machineFacts, now }), href: runHref?.(r.id), ...linksOf?.(r) })));
	const runOf = (id: string) => overview.recent.find((r) => r.id === id);
	const compare = $derived(`vs the ${days} days before`);
	const machines = $derived(overview.machines.filter((m) => m.kind !== "phone").slice(0, 5));
	const places = $derived(overview.machines.filter((m) => m.kind !== "phone"));
	const placeName = (m: MachineRow) => `${m.kind === "computer" ? "Local" : "Remote"} · ${m.name}`;
	const whereText = $derived(!where ? "anywhere" : where === "web" ? "web" : (overview.machines.find((m) => m.id === where)?.name ?? "a machine"));
	const statusText = $derived(STATUSES.find((s) => s.value === status)?.label ?? null);
	const dates = $derived(rangeLabel(days, now));

	/** CPU and memory while the machine's runner says them, else its disk. */
	function gaugesOf(m: MachineRow) {
		const load = overview.loads.get(m.id);
		const live = load ? [loadGauge("CPU", load.cpu), loadGauge("Mem", load.mem)].filter((g) => g !== null) : [];
		if (live.length) return live;
		const disk = diskGauge(m.disk);
		return disk ? [disk] : [];
	}

	/** The web runners' minutes this month: of the plan's, or just how many when not metered. */
	const web = $derived.by(() => {
		const m = overview.minutes;
		if (!m) return null;
		const n = (x: number) => x.toLocaleString("en-US");
		if (m.included === null) return { detail: `Yard · ${n(m.minutes)} min this month`, gauges: [] };
		const value = m.included ? Math.min(100, Math.round((m.minutes / m.included) * 100)) : 100;
		return { detail: "Yard", gauges: [{ label: "Minutes", value, text: `${n(m.minutes)} of ${n(m.included)} min` }] };
	});

	function toggleKind(kind: RunKind) {
		onkinds(kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]);
	}

	function runLabel(run: Run): string {
		const key = run.projectId ? projects.get(run.projectId) : null;
		return `${key ? `${key} ` : ""}Run #${run.number}`;
	}
	const machineName = (id: string | null | undefined) => (id ? (overview.machines.find((m) => m.id === id)?.name ?? null) : null);
</script>

<div class="y-runs" class:phone>
	<div class="y-filters" data-no-clip>
		<Segmented
			size="sm"
			role="radio"
			label="Range"
			value={String(days)}
			onchange={(v) => onrange(Number(v) as RangeDays)}
			items={RANGES.map((d) => ({ value: String(d), label: `${d} days` }))}
		/>
		<span class="p-c3 p-sm p-num whitespace-nowrap" data-runs-dates>{dates}</span>
		<Button variant="secondary" size="sm" icon="list-filter" haspopup="menu" expanded={!!kindAnchor} onclick={(e) => (kindAnchor = kindAnchor ? null : (e.currentTarget as HTMLElement))}>
			Kind: {overview.kindLabel}
		</Button>
		{#if kindAnchor}
			<Menu anchor={kindAnchor} label="Kind" onclose={() => (kindAnchor = null)}>
				<MenuItem checked={kinds.length === 0} onselect={() => onkinds([])}>All kinds</MenuItem>
				{#each KINDS as kind (kind)}
					<MenuItem toggle checked={kinds.includes(kind)} onselect={() => toggleKind(kind)}>{KIND_LABEL[kind]}</MenuItem>
				{/each}
			</Menu>
		{/if}
		{#if onwhere}
			<Button variant="secondary" size="sm" icon="server" haspopup="menu" expanded={!!whereAnchor} onclick={(e) => (whereAnchor = whereAnchor ? null : (e.currentTarget as HTMLElement))}>
				Runs on: {whereText}
			</Button>
			{#if whereAnchor}
				<Menu anchor={whereAnchor} label="Runs on" onclose={() => (whereAnchor = null)} data={{ "data-runs-menu": "m-where" }}>
					<MenuItem checked={!where} onselect={() => onwhere(null)}>Anywhere</MenuItem>
					<MenuDivider />
					{#each places as m (m.id)}
						<MenuItem checked={where === m.id} icon={m.kind === "computer" ? "laptop" : "server"} hint={m.online ? undefined : "Offline"} onselect={() => onwhere(m.id)}>{placeName(m)}</MenuItem>
					{/each}
					<MenuItem checked={where === "web"} icon="globe" onselect={() => onwhere("web")}>Web</MenuItem>
				</Menu>
			{/if}
		{/if}
		{#if onstatus}
			{#if statusText}
				<Button variant="secondary" size="sm" icon="circle-dot" haspopup="menu" expanded={!!statusAnchor} onclick={(e) => (statusAnchor = statusAnchor ? null : (e.currentTarget as HTMLElement))}>
					Status: {statusText}
				</Button>
			{:else}
				<Button variant="ghost" size="sm" icon="plus" haspopup="menu" expanded={!!statusAnchor} onclick={(e) => (statusAnchor = statusAnchor ? null : (e.currentTarget as HTMLElement))}>Filter</Button>
			{/if}
			{#if statusAnchor}
				<Menu anchor={statusAnchor} label="Status" onclose={() => (statusAnchor = null)} data={{ "data-runs-menu": "m-status" }}>
					{#each STATUSES as s (s.value)}
						<MenuItem checked={status === s.value} onselect={() => onstatus(s.value)}>{s.label}</MenuItem>
					{/each}
					{#if status}
						<MenuDivider />
						<MenuItem icon="x" onselect={() => onstatus(null)}>Remove filter</MenuItem>
					{/if}
				</Menu>
			{/if}
		{/if}
		{#if !phone}<span class="p-c3">Compared with the {days} days before</span>{/if}
		{#if onsummarise}<Button variant="ghost" size="sm" icon="bot" onclick={onsummarise}>Summarise this week</Button>{/if}
		{#if overview.views.length}
			<span class="y-views">
				{#each overview.views as view (view.id)}
					<Button variant="ghost" size="sm" icon={view.pinnedToSidebar ? "pin" : "star"} onclick={() => onview(view)}>{view.name}</Button>
				{/each}
			</span>
		{/if}
	</div>

	{#if overview.error}
		<Alert tone="danger" title="Could not read the runs">{overview.error}</Alert>
	{/if}

	{#each overview.alerts as run (run.id)}
		<DiagnosisAlert
			run={runLabel(run)}
			cause={run.diagnosis?.cause ?? "see its logs"}
			text={run.diagnosis?.text ?? ""}
			fixes={onfix ? (run.diagnosis?.fixes ?? []) : []}
			{machineName}
			ranOn={machineName(run.machineId)}
			busy={fixBusy?.(run.id) ?? null}
			onfix={(f) => onfix?.(run, f)}
			onexplain={onexplain ? () => onexplain(run, runLabel(run)) : undefined}
			href={runHref?.(run.id)}
			ondismiss={() => overview.dismiss(run.id)}
		/>
	{/each}

	<div class="p-stats y-tiles">
		{#each overview.kpis.tiles as tile (tile.id)}
			<KpiTile
				label={tile.label}
				icon={tile.icon}
				value={overview.kpis.loaded ? tile.value : "…"}
				delta={tile.delta}
				compare={phone ? undefined : compare}
				spark={phone ? [] : tile.spark}
				active={overview.tile === tile.id}
				onclick={tile.kind ? () => overview.pickTile(tile.id) : undefined}
			/>
		{/each}
	</div>

	<div class="y-cols">
		<div class="y-main">
			<RunsChart
				days={overview.kpis.days}
				{mode}
				{onmode}
				loading={!overview.kpis.loaded}
				selected={overview.day}
				onday={(d) => overview.pickDay(d)}
				height={phone ? 140 : 180}
				scope={where ? `on ${whereText}` : undefined}
				annotations={overview.quiet}
			/>

			<section class="p-card" aria-label="Recent runs">
				<header class="p-card-head">
					<span>Recent runs</span>
					{#if overview.running}<span class="p-c3 p-num" data-runs-running>{overview.running} running</span>{/if}
					{#if overview.tile || overview.day || statusText}
						<span class="p-c3 truncate">{[overview.shownKinds.map((k) => KIND_LABEL[k]).join(", "), overview.day, statusText].filter(Boolean).join(" · ")}</span>
					{/if}
					{#if overview.tile || overview.day || overview.more || overview.expanded}
						<span class="p-card-actions">
							{#if overview.tile || overview.day}<Button variant="ghost" size="sm" onclick={() => overview.showAll()}>Show all</Button>{/if}
							{#if overview.more || overview.expanded}
								<Button variant="ghost" size="sm" onclick={() => overview.toggleExpanded()}>
									{#if overview.expanded}Show fewer{:else}View all<Icon name="arrow-right" class="p-i" />{/if}
								</Button>
							{/if}
						</span>
					{/if}
				</header>
				{#if overview.loaded && !overview.runs.length}
					<EmptyState title="No runs in the last {days} days">Runs of agents, tests, deploys and automations show here as they start.</EmptyState>
				{:else if overview.loaded && !overview.recent.length && statusText}
					<p class="p-card-body p-c3 m-0">No {statusText.toLowerCase()} runs in the last {days} days.</p>
				{:else}
					<RunsTable
						{rows}
						layout={phone ? "list" : "table"}
						{selected}
						onselect={(r) => (selected = r.id)}
						menu={menuOf ? (row) => ((run) => (run ? menuOf(run) : []))(runOf(row.id)) : undefined}
						onmenu={(id, row) => ((run) => run && onmenu?.(id, run))(runOf(row.id))}
						label="Recent runs"
					/>
				{/if}
			</section>
		</div>

		<aside class="y-side">
			<section class="p-card" aria-label="Machines">
				<header class="p-card-head">
					<span>Machines</span>
					<span class="p-c3 p-num">{overview.machines.filter((m) => m.online).length} of {overview.machines.length} online</span>
					<span class="p-card-actions"><Button variant="ghost" size="sm" href={machinesHref}>Manage</Button></span>
				</header>
				{#if machines.length}
					{#each machines as m (m.id)}
						<MachineMeter
							name={m.name}
							kind={m.kind === "computer" ? "computer" : "box"}
							detail={[m.scope === "personal" ? (m.owner?.name ?? "Personal") : m.scope === "official" ? "Yard" : "Org", m.region].filter(Boolean).join(" · ")}
							online={m.online}
							gauges={gaugesOf(m)}
						/>
					{/each}
				{:else if !web}
					<p class="p-card-body p-c3 m-0">No machines yet. Runs go to the web runner.</p>
				{/if}
				{#if web}
					<MachineMeter name="Web runners" kind="web" detail={web.detail} gauges={web.gauges} wide />
				{/if}
			</section>
			<PinsCard rows={pins} {onunpin} onmove={onmovepin} />
		</aside>
	</div>
</div>

<style>
	.y-runs {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 14px 20px 24px;
		min-width: 0;
	}
	.y-filters {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		min-width: 0;
	}
	.y-views {
		display: flex;
		gap: 2px;
		margin-left: auto;
		flex-wrap: wrap;
	}
	.y-cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 14px;
		align-items: start;
	}
	.y-main,
	.y-side {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	@media (max-width: 1100px) {
		.y-cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 900px) {
		.y-tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	.phone {
		padding: 12px;
		gap: 12px;
	}
	.phone .y-tiles {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}
	.phone .y-tiles :global(.p-stat) {
		grid-template-columns: minmax(0, 1fr);
	}
</style>

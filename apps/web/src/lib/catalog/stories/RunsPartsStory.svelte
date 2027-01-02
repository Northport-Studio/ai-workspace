<script lang="ts">
	// W41: the Runs app's parts over demo numbers. What a host keeps (the chart's mode, the picked day, the pins' order)
	// is kept here.
	import { KpiTile, MachineMeter, PinsCard, RunsChart, RunsTable, RunStatusLabel, type PinnedRow, type RunState, type RunsDay, type RunsTableRow } from "@yard/shared/ui";

	interface Props {
		kind: "KpiTile" | "RunsChart" | "RunsTable" | "RunStatusLabel" | "MachineMeter" | "PinsCard";
		tone?: "good" | "bad" | "none";
		active?: boolean;
		mode?: "chart" | "table";
		loading?: boolean;
		layout?: "table" | "list";
		empty?: boolean;
		status?: RunState;
		variant?: "chip" | "plain" | "icon";
		online?: boolean;
	}

	let { kind, tone = "good", active = false, mode = "chart", loading = false, layout = "table", empty = false, status = "running", variant = "plain", online = true }: Props = $props();

	let chartMode = $state<"chart" | "table">("chart"); // ui-state: catalog demo, the chart's Chart / Table switch
	let day = $state<string | null>(null); // ui-state: catalog demo, the picked day
	let pressed = $state(false); // ui-state: catalog demo, the tile's filter
	$effect.pre(() => {
		chartMode = mode;
	});

	const SUCC = [14, 18, 11, 20, 22, 9, 6, 17, 21, 19, 24, 16, 12, 8];
	const FAIL = [1, 3, 0, 2, 5, 1, 0, 2, 1, 4, 2, 1, 0, 3];
	const days: RunsDay[] = SUCC.map((s, i) => {
		const d = new Date(Date.UTC(2026, 11, 17 + i));
		const iso = d.toISOString().slice(0, 10);
		return {
			day: iso,
			x: d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
			label: i === SUCC.length - 1 ? "Today, so far" : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
			succeeded: s,
			failed: FAIL[i]!,
		};
	});

	const rows: RunsTableRow[] = [
		{ id: "1", number: 1204, status: "running", title: "Add the ferry timetable import", agent: "claude", href: "#chat", runHref: "#run", about: { icon: "circle-dot", type: "issue", id: "FERRY-12", title: "Import the timetable", href: "#item" }, project: "FERRY", ranOn: { where: "remote", label: "gpu-box" }, started: "11:02 · running" },
		{ id: "2", number: 1203, status: "failed", title: "unit, typecheck", project: "SHED", ranOn: { where: "local", label: "alex-mbp" }, started: "10:40 · 2m 14s", detail: "212 passed · 3 failed" },
		{ id: "3", number: 1202, status: "succeeded", title: "Deploy web to production", project: "SHED", ranOn: { where: "web", label: "Web" }, started: "10:12 · 4m 12s" },
		{ id: "4", number: 1201, status: "warning", title: "Nightly link check", project: "DOCS", ranOn: { where: "remote", label: "box-eu-2", offline: true }, started: "09:00 · 38s" },
		{ id: "5", number: 1200, status: "cancelled", title: "Reply to the tide-table thread", agent: "codex", project: "FERRY", ranOn: null, started: "Dec 29 · 1m 2s" },
	];

	let pins = $state<PinnedRow[]>([
		{ id: "a", label: "Release checklist", href: "#", icon: "file-text" },
		{ id: "b", label: "SHED-12", href: "#", icon: "circle-dot" },
		{ id: "c", label: "Run #1191", href: "#", icon: "play" },
	]); // ui-state: catalog demo, the pins a host keeps
	function move(id: string, to: number) {
		const from = pins.findIndex((p) => p.id === id);
		if (from < 0) return;
		const next = [...pins];
		const [p] = next.splice(from, 1);
		next.splice(to > from ? to - 1 : to, 0, p!);
		pins = next;
	}
</script>

{#if kind === "KpiTile"}
	<div class="grid w-[640px] grid-cols-2 gap-3">
		<KpiTile
			label="Agent runs"
			icon="bot"
			value="214"
			delta={tone === "none" ? null : { text: tone === "good" ? "+18%" : "−12%", dir: tone === "good" ? "up" : "down", tone: tone === "good" ? "good" : "bad" }}
			compare="vs the 30 days before"
			spark={SUCC}
			active={active || pressed}
			onclick={() => (pressed = !pressed)}
		/>
		<KpiTile label="Median run time" icon="clock" value="4m 12s" delta={{ text: "+9%", dir: "up", tone: "bad" }} compare="vs the 30 days before" />
	</div>
{:else if kind === "RunsChart"}
	<RunsChart class="w-[680px]" days={empty ? [] : days} mode={chartMode} onmode={(m) => (chartMode = m)} onday={(d) => (day = d)} selected={day} {loading} />
{:else if kind === "RunsTable"}
	<div class={layout === "list" ? "w-[390px]" : "w-[760px]"}><RunsTable rows={empty ? [] : rows} {layout} selected="2" /></div>
{:else if kind === "RunStatusLabel"}
	<div class="flex flex-wrap items-center gap-3">
		<RunStatusLabel {status} {variant} />
		{#each ["queued", "succeeded", "failed", "warning", "cancelled", "moved"] as const as s (s)}<RunStatusLabel status={s} {variant} />{/each}
	</div>
{:else if kind === "MachineMeter"}
	<div class="p-card w-[420px]">
		<MachineMeter name="gpu-box" kind="box" detail="Remote · eu-west" {online} gauges={online ? [{ label: "Disk", value: 62, text: "62%" }, { label: "Runs", value: 40, text: "2 of 5" }] : []} />
		<MachineMeter name="alex-mbp" kind="computer" detail="Alex's computer" gauges={[{ label: "Disk", value: 91, text: "91%" }]} />
		<MachineMeter name="Web runner" kind="web" detail="Minutes this month" gauges={[{ label: "Minutes", value: 21, text: "410 / 2000" }]} />
	</div>
{:else}
	<PinsCard class="w-[320px]" rows={empty ? [] : pins} onmove={move} onunpin={(r) => (pins = pins.filter((p) => p.id !== r.id))} onadd={() => {}} />
{/if}

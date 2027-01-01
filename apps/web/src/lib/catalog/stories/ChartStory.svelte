<script lang="ts">
	// F26: one chart over demo series. The selected column is kept here, as a host would act on it.
	import { Chart, type ChartKind, type ChartSeriesData } from "@yard/shared/ui";

	interface Props {
		kind?: ChartKind;
		stacked?: boolean;
		loading?: boolean;
		series?: number;
	}

	let { kind = "line", stacked = false, loading = false, series = 3 }: Props = $props();

	let picked = $state<number | null>(null); // ui-state: catalog demo

	const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
	const all: ChartSeriesData[] = [
		{ id: "api", label: "api", values: [120, 132, 101, 134, 90, 230, 210, 182, 191, 234, 290, 330] },
		{ id: "web", label: "web", values: [220, 182, 191, 234, 290, 330, 310, 201, 154, 190, 330, 410] },
		{ id: "jobs", label: "jobs", values: [150, 232, 201, 154, 190, 330, 410, 132, null, 134, 90, 230] },
		{ id: "edge", label: "edge", values: [80, 92, 61, 74, 50, 130, 110, 82, 91, 64, 90, 130] },
	];
	const shown = $derived(kind === "sparkline" ? all.slice(0, 1) : all.slice(0, series));
</script>

<div class="flex flex-col gap-2 {kind === 'sparkline' ? 'w-[160px]' : kind === 'donut' ? 'w-[320px]' : 'w-[560px]'}">
	<Chart
		{kind}
		series={shown}
		x={days}
		{stacked}
		{loading}
		label="Requests per day"
		height={kind === "sparkline" ? 32 : 180}
		yFormat={(v) => `${v}`}
		highlight={picked === null ? [] : [picked]}
		onSelect={(i) => (picked = picked === i ? null : i)}
	/>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">{picked === null ? "Tab to the chart, arrows move the cursor, Enter picks a column." : `Picked ${days[picked]}.`}</span>
</div>

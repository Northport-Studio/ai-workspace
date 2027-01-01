<script lang="ts" module>
	/** One line: its name (said in the legend and the tooltip) and a value per point of `labels`. Null: no value there. */
	export interface ChartSeries {
		name: string;
		values: (number | null)[];
	}
</script>

<script lang="ts">
	// A monitor's line chart: Pane's Chart (data/Chart.svelte); lines take `--chart-1..6` in order.
	import Chart from "../data/Chart.svelte";

	interface Props {
		/** The x positions, oldest first: dates, hours, names. */
		labels: string[];
		series: ChartSeries[];
		/** What the chart shows, for assistive technology and as its name. */
		label: string;
		/** Says a value: `(v) => "€1,284"`. */
		format?: (value: number) => string;
		height?: number;
		/** Points to mark (outliers, slow runs), by index: dots in the danger colour, with their word in the tooltip. */
		marked?: number[];
		/** The word for a marked point in its tooltip ("slow"). */
		markedLabel?: string;
	}

	let { labels, series, label, format = (v) => v.toLocaleString(), height = 160, marked = [], markedLabel = "flagged" }: Props = $props();

	const shown = $derived(series.slice(0, 6).map((s, i) => ({ id: `${i}:${s.name}`, label: s.name, values: s.values })));
</script>

<div data-line-chart={label}>
	<Chart kind="line" series={shown} x={labels} {label} yFormat={format} {height} {marked} {markedLabel} />
</div>

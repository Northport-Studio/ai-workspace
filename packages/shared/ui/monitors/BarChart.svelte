<script lang="ts">
	// A monitor's bar chart: Pane's Chart (data/Chart.svelte) with one series; the props are the monitors' own.
	import Chart from "../data/Chart.svelte";

	interface Props {
		/** One label per bar: hours, days, names. */
		labels: string[];
		values: (number | null)[];
		/** What the chart shows, for assistive technology and as its name. */
		label: string;
		format?: (value: number) => string;
		height?: number;
		/** Bars to stress (the ones the card is about), by index; the rest are dimmed. Empty: every bar in the chart colour. */
		highlight?: number[];
	}

	let { labels, values, label, format = (v) => v.toLocaleString(), height = 160, highlight = [] }: Props = $props();
</script>

<div data-bar-chart={label}>
	<Chart kind="bar" series={[{ id: "value", label, values }]} x={labels} {label} yFormat={format} {height} {highlight} legend={false} />
</div>

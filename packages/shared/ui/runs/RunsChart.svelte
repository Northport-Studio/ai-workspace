<script lang="ts" module>
	export interface RunsDay {
		/** `YYYY-MM-DD`: what `onday` hands back. */
		day: string;
		/** The axis label ("Dec 4"). */
		x: string;
		/** The table's and the tip's label ("Today, so far", "Tue, Dec 4"). */
		label: string;
		succeeded: number;
		failed: number;
	}
</script>

<script lang="ts">
	// "Agent runs per day" (W41): stacked bars, Succeeded (chart 7) under Failed (chart 4), with a legend and a tip
	// (date, counts, failure rate) per day; Chart / Table switches to the same numbers as rows, today first. Colour is
	// never alone: the legend names both series and the table carries every number.
	import Chart from "../data/Chart.svelte";
	import type { ChartAnnotation } from "../data/chart.ts";
	import Segmented from "../controls/Segmented.svelte";

	interface Props {
		title?: string;
		/** Oldest first. */
		days: RunsDay[];
		mode: "chart" | "table";
		onmode: (mode: "chart" | "table") => void;
		/** A day picked: a bar clicked, a row chosen. */
		onday?: (day: string) => void;
		/** The day picked, marked in the table. */
		selected?: string | null;
		loading?: boolean;
		height?: number;
		/** What the numbers cover, after the counts ("all projects and machines"). */
		scope?: string;
		/** Notes over spans of days ("No runs"), by index into `days`. */
		annotations?: ChartAnnotation[];
		class?: string;
	}

	let { title = "Agent runs per day", days, mode, onmode, onday, selected = null, loading = false, height = 180, scope, annotations = [], class: klass = "" }: Props = $props();

	const series = $derived([
		{ id: "succeeded", label: "Succeeded", values: days.map((d) => d.succeeded), color: 7 as const },
		{ id: "failed", label: "Failed", values: days.map((d) => d.failed), color: 4 as const },
	]);
	const rate = (d: RunsDay) => {
		const total = d.succeeded + d.failed;
		if (!total) return "—";
		const p = (d.failed / total) * 100;
		return `${p > 0 && p < 1 ? p.toFixed(1) : Math.round(p)}%`;
	};
	const newestFirst = $derived([...days].reverse());
	const total = $derived(days.reduce((a, d) => a + d.succeeded + d.failed, 0));
	const failed = $derived(days.reduce((a, d) => a + d.failed, 0));
	const summary = $derived([`${total.toLocaleString()} ${total === 1 ? "run" : "runs"}`, failed ? `${failed.toLocaleString()} failed` : "", scope ?? ""].filter(Boolean).join(" · "));
</script>

<section class="p-card y-runs-chart {klass}" aria-label={title}>
	<header class="p-card-head">
		<span class="truncate">{title}</span>
		<span class="p-c3 p-num truncate" data-runs-summary>{summary}</span>
		<span class="p-card-actions">
			<Segmented
				size="sm"
				role="tabs"
				label="Show as"
				value={mode}
				onchange={(v) => onmode(v as "chart" | "table")}
				items={[
					{ value: "chart", label: "Chart" },
					{ value: "table", label: "Table" },
				]}
			/>
		</span>
	</header>
	<div class="p-card-body">
		{#if mode === "chart"}
			<Chart kind="bar" stacked integer {annotations} {series} x={days.map((d) => d.x)} {height} {loading} legend label="{title}: succeeded and failed runs" onSelect={(i) => days[i] && onday?.(days[i].day)}>
				{#snippet tooltip(i)}
					{@const d = days[i]}
					{#if d}
						<div class="t">{d.label}</div>
						<div class="r"><span class="k" style="background:var(--chart-7)"></span><b>{d.succeeded}</b><span>Succeeded</span></div>
						<div class="r"><span class="k" style="background:var(--chart-4)"></span><b>{d.failed}</b><span>Failed</span></div>
						<div class="r"><span class="k" style="background:transparent"></span><b>{rate(d)}</b><span>Failure rate</span></div>
					{/if}
				{/snippet}
			</Chart>
		{:else}
			<div class="y-runs-table">
				<table class="p-table">
					<thead>
						<tr><th scope="col">Day</th><th scope="col" class="num">Succeeded</th><th scope="col" class="num">Failed</th><th scope="col" class="num">Total</th><th scope="col" class="num">Failure rate</th></tr>
					</thead>
					<tbody>
						{#each newestFirst as d (d.day)}
							<tr class:is-selected={selected === d.day} onclick={() => onday?.(d.day)}>
								<td>{d.label}</td>
								<td class="num p-num">{d.succeeded}</td>
								<td class="num p-num">{d.failed}</td>
								<td class="num p-num">{d.succeeded + d.failed}</td>
								<td class="num p-num">{rate(d)}</td>
							</tr>
						{:else}
							<tr><td colspan="5" class="text-(--text-3)">No runs in this period</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</section>

<style>
	.y-runs-table {
		max-height: 260px;
		overflow: auto;
	}
	.num {
		text-align: right;
	}
</style>

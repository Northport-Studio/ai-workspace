<script lang="ts" module>
	import type { ChartTone } from "./chart-tones.ts";

	/** One kind of column: a value per point of `labels`. */
	export interface ColumnSeries {
		name: string;
		values: number[];
		tone: ChartTone;
	}
</script>

<script lang="ts">
	import { axisIndexes, FILL, ticks } from "./chart-tones.ts";

	interface Props {
		/** Says each point in the tooltip, oldest first: "Wed 15 Oct". */
		labels: string[];
		/** Short words under the axis, one per point. Defaults to `labels`. */
		axis?: string[];
		/** `stacked`: one column per point, the series on top of each other (the first at the bottom); `grouped`: side by side. */
		series: ColumnSeries[];
		mode?: "stacked" | "grouped";
		/** A dashed line over the columns: the period before. */
		line?: { name: string; values: number[] };
		label: string;
		format?: (value: number) => string;
		formatAxis?: (value: number) => string;
		height?: number;
	}

	let { labels, axis, series, mode = "stacked", line, label, format = (v) => v.toLocaleString("en-US"), formatAxis, height = 220 }: Props = $props();

	const PAD = { top: 12, right: 8, bottom: 26, left: 44 };
	let width = $state(600);
	const n = $derived(labels.length);
	const totals = $derived(labels.map((_, i) => series.reduce((s, c) => s + (c.values[i] ?? 0), 0)));
	const highest = $derived(Math.max(0, ...(mode === "stacked" ? totals : series.flatMap((s) => s.values)), ...(line?.values ?? [])));
	const steps = $derived(ticks(highest));
	const top = $derived(steps[steps.length - 1] || 1);
	const slot = $derived((width - PAD.left - PAD.right) / Math.max(n, 1));
	const gap = $derived(Math.min(6, slot * 0.25));
	const cx = (i: number) => PAD.left + slot * i + slot / 2;
	const y = (v: number) => PAD.top + (1 - Math.max(0, v) / top) * (height - PAD.top - PAD.bottom);
	const ax = $derived(axis ?? labels);
	const bars = $derived(
		labels.flatMap((_, i) => {
			if (mode === "grouped") {
				const w = Math.max(1, (slot - gap) / Math.max(series.length, 1) - 1);
				return series.map((s, si) => ({ key: `${i}:${si}`, x: PAD.left + slot * i + gap / 2 + si * (w + 1), y: y(s.values[i] ?? 0), w, h: y(0) - y(s.values[i] ?? 0), tone: s.tone }));
			}
			let base = 0;
			return series.map((s, si) => {
				const v = s.values[i] ?? 0;
				const bar = { key: `${i}:${si}`, x: PAD.left + slot * i + gap / 2, y: y(base + v), w: Math.max(1, slot - gap), h: y(base) - y(base + v), tone: s.tone };
				base += v;
				return bar;
			});
		}),
	);
	const linePath = $derived(line && n > 1 ? line.values.map((v, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ") : "");

	let hover = $state<number | null>(null);
	function move(event: PointerEvent) {
		if (n === 0) return;
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const at = ((event.clientX - box.left) / box.width) * width;
		hover = Math.min(n - 1, Math.max(0, Math.floor((at - PAD.left) / slot)));
	}
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max((cx(hover) / width) * 100, 14), 86));
</script>

<figure class="relative m-0 min-w-0" data-column-chart={label}>
	<div class="relative w-full" bind:clientWidth={width} style="height:{height}px">
		<svg {width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={label} class="block overflow-visible" onpointermove={move} onpointerleave={() => (hover = null)}>
			{#each steps as s (s)}
				<line x1={PAD.left} x2={width - PAD.right} y1={y(s) + 0.5} y2={y(s) + 0.5} class="stroke-line" stroke-width="1" />
				<text x={PAD.left - 8} y={y(s) + 4} text-anchor="end" class="fill-fg-muted text-(length:--text-sm)/(--lh) tabular-nums">{(formatAxis ?? format)(s)}</text>
			{/each}
			{#if hover !== null}<rect x={PAD.left + slot * hover} y={PAD.top} width={slot} height={y(0) - PAD.top} class="fill-surface-hover" />{/if}
			{#each bars as b (b.key)}
				{#if b.h > 0}<rect x={b.x} y={b.y} width={b.w} height={Math.max(b.h - (mode === "stacked" ? 1 : 0), 0.5)} rx="1.5" class={FILL[b.tone]} />{/if}
			{/each}
			{#if linePath}<path d={linePath} fill="none" class="stroke-(--track)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round" />{/if}
			{#each axisIndexes(n, width < 420 ? 3 : 5) as i (i)}
				<text x={cx(i)} y={height - 6} text-anchor={i === 0 && n > 5 ? "start" : i === n - 1 && n > 5 ? "end" : "middle"} class="fill-fg-muted text-(length:--text-sm)/(--lh)">{ax[i]}</text>
			{/each}
		</svg>
		{#if hover !== null}
			<div class="pointer-events-none absolute top-0 z-10 flex w-max -translate-x-1/2 flex-col gap-0.5 rounded-(--r-2) border border-line bg-(--panel) px-2.5 py-1.5 text-(length:--text-sm)/(--lh) shadow-overlay" style="left:{tipLeft}%" role="status">
				<span class="font-medium text-fg">{labels[hover]}</span>
				{#each [...series].reverse() as s (s.name)}<span class="text-fg">{s.name}: {format(s.values[hover] ?? 0)}</span>{/each}
				{#if mode === "stacked" && series.length > 1}<span class="text-fg">All: {format(totals[hover] ?? 0)}</span>{/if}
				{#if line}<span class="text-(--text-2)">{line.name}: {format(line.values[hover] ?? 0)}</span>{/if}
			</div>
		{/if}
	</div>
</figure>

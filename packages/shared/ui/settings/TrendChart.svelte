<script lang="ts" module>
	import type { ChartTone } from "./chart-tones.ts";

	/** One line: a value per point of `labels`. `dashed` draws the period before. */
	export interface TrendSeries {
		name: string;
		values: number[];
		tone: ChartTone;
		dashed?: boolean;
	}
</script>

<script lang="ts">
	import { axisIndexes, STROKE, ticks } from "./chart-tones.ts";

	interface Props {
		/** Says each point in the tooltip, oldest first: "Wed 15 Oct". */
		labels: string[];
		/** Short words under the axis, one per point: "15 Oct". Defaults to `labels`. */
		axis?: string[];
		series: TrendSeries[];
		/** What the chart shows, for assistive technology. */
		label: string;
		/** Says a value: `(v) => "$1,284"`. */
		format?: (value: number) => string;
		/** Says a value on the axis, shorter. Defaults to `format`. */
		formatAxis?: (value: number) => string;
		height?: number;
		/** Shade the area under the first line. */
		area?: boolean;
	}

	let { labels, axis, series, label, format = (v) => v.toLocaleString("en-US"), formatAxis, height = 220, area = true }: Props = $props();

	const PAD = { top: 12, right: 8, bottom: 26, left: 44 };
	let width = $state(600);
	const steps = $derived(ticks(Math.max(0, ...series.flatMap((s) => s.values.filter(Number.isFinite)))));
	const top = $derived(steps[steps.length - 1] || 1);
	const n = $derived(labels.length);
	const x = (i: number) => PAD.left + (n > 1 ? (i / (n - 1)) * (width - PAD.left - PAD.right) : (width - PAD.left - PAD.right) / 2);
	const y = (v: number) => PAD.top + (1 - Math.max(0, v) / top) * (height - PAD.top - PAD.bottom);
	const path = (values: number[]) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
	const first = $derived(series.find((s) => !s.dashed));
	const shaded = $derived(area && first && n > 1 ? `${path(first.values)} L${x(n - 1).toFixed(1)} ${y(0)} L${x(0).toFixed(1)} ${y(0)} Z` : "");
	const ax = $derived(axis ?? labels);

	let hover = $state<number | null>(null);
	function move(event: PointerEvent) {
		if (n === 0) return;
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const at = ((event.clientX - box.left) / box.width) * width;
		hover = Math.min(n - 1, Math.max(0, Math.round(((at - PAD.left) / (width - PAD.left - PAD.right)) * (n - 1))));
	}
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max((x(hover) / width) * 100, 14), 86));
</script>

<figure class="relative m-0 min-w-0" data-trend-chart={label}>
	<div class="relative w-full" bind:clientWidth={width} style="height:{height}px">
		<svg {width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={label} class="block overflow-visible" onpointermove={move} onpointerleave={() => (hover = null)}>
			{#each steps as s (s)}
				<line x1={PAD.left} x2={width - PAD.right} y1={y(s) + 0.5} y2={y(s) + 0.5} class="stroke-line" stroke-width="1" />
				<text x={PAD.left - 8} y={y(s) + 4} text-anchor="end" class="fill-fg-muted text-(length:--text-sm)/(--lh) tabular-nums">{(formatAxis ?? format)(s)}</text>
			{/each}
			{#each axisIndexes(n, width < 420 ? 3 : 5) as i (i)}
				<text x={x(i)} y={height - 6} text-anchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} class="fill-fg-muted text-(length:--text-sm)/(--lh)">{ax[i]}</text>
			{/each}
			{#if shaded}<path d={shaded} class="fill-fg" opacity="0.06" />{/if}
			{#each series as s (s.name)}
				{#if n > 1}
					<path d={path(s.values)} fill="none" class={STROKE[s.tone]} stroke-width={s.dashed ? 2 : 2.25} stroke-dasharray={s.dashed ? "5 4" : undefined} stroke-linejoin="round" stroke-linecap="round" />
				{/if}
			{/each}
			{#if hover !== null}
				<line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={height - PAD.bottom} class="stroke-line-strong" stroke-width="1" />
				{#each series as s (s.name)}
					{@const v = s.values[hover]}
					{#if v !== undefined}<circle cx={x(hover)} cy={y(v)} r="4" class="{s.dashed ? 'fill-surface' : 'fill-current'} {STROKE[s.dashed ? 'previous' : s.tone]} {s.dashed ? '' : 'text-fg'}" stroke-width="2" />{/if}
				{/each}
			{/if}
		</svg>
		{#if hover !== null}
			<div class="pointer-events-none absolute top-0 z-10 flex w-max -translate-x-1/2 flex-col gap-0.5 rounded-(--r-2) border border-line bg-(--panel) px-2.5 py-1.5 text-(length:--text-sm)/(--lh) shadow-overlay" style="left:{tipLeft}%" role="status">
				<span class="font-medium text-fg">{labels[hover]}</span>
				{#each series as s (s.name)}
					{@const v = s.values[hover]}
					<span class={s.dashed ? "text-(--text-2)" : "text-fg"}>{s.name}: {v === undefined ? "None" : format(v)}</span>
				{/each}
			</div>
		{/if}
	</div>
</figure>

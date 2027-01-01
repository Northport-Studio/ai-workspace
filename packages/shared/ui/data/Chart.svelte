<script lang="ts">
	import type { Snippet } from "svelte";
	import { areaPath, barLayout, chartKey, colorClass, donutArcs, hoverIndex, linearScale, linePath, pointX, stackValues, yDomain, type ChartAnnotation, type ChartKind, type ChartSeries } from "./chart.ts";

	interface Props {
		kind?: ChartKind;
		series: ChartSeries[];
		/** One per value: labels, or dates (said with `xFormat`). */
		x: (string | Date)[];
		stacked?: boolean;
		yFormat?: (v: number) => string;
		xFormat?: (x: string | Date) => string;
		/** px of the plot. */
		height?: number;
		/** Shows the series names under the plot (on when there is more than one). */
		legend?: boolean;
		/** What the chart shows, for assistive technology. */
		label: string;
		/** Marks x indexes (outliers, slow runs) with a dot on the first series. */
		marked?: number[];
		/** The word for a marked point in its tip ("slow"). */
		markedLabel?: string;
		/** Draws the rest of the columns dimmed, e.g. bars a card is about. Empty: none dimmed. */
		highlight?: number[];
		/** Shows a loading state instead of the plot. */
		loading?: boolean;
		/** The values are counts: the y axis ticks whole numbers only. */
		integer?: boolean;
		/** Notes over a span of columns ("Studio closed"): a rule above them with the label. */
		annotations?: ChartAnnotation[];
		onHover?: (index: number | null) => void;
		onSelect?: (index: number) => void;
		/** The tip's body for the hovered column. */
		tooltip?: Snippet<[number]>;
		class?: string;
	}

	let {
		kind = "line",
		series,
		x,
		stacked = false,
		yFormat = (v) => v.toLocaleString(),
		xFormat = (v) => (v instanceof Date ? v.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : v),
		height = 160,
		legend,
		label,
		marked = [],
		markedLabel = "flagged",
		highlight = [],
		loading = false,
		integer = false,
		annotations = [],
		onHover,
		onSelect,
		tooltip,
		class: klass = "",
	}: Props = $props();

	let width = $state(600); // ui-state: the drawn width, from the box
	let hover = $state<number | null>(null); // ui-state: the hovered or focused column
	let dimmed = $state<string | null>(null); // ui-state: the series the legend points at

	const spark = $derived(kind === "sparkline");
	const PAD = $derived(spark ? { top: 2, right: 2, bottom: 2, left: 2 } : { top: 8, right: 8, bottom: 20, left: 36 });
	const n = $derived(x.length);
	const plotW = $derived(Math.max(1, width - PAD.left - PAD.right));
	const plotH = $derived(Math.max(1, height - PAD.top - PAD.bottom));
	const stack = $derived(stacked && (kind === "bar" || kind === "area"));
	const scale = $derived(yDomain(series, stack, 4, integer));
	const y = $derived(linearScale(scale.domain, [PAD.top + plotH, PAD.top]));
	const tops = $derived(stack ? stackValues(series) : null);
	const xAt = (i: number) => pointX(i, n, PAD.left, plotW);
	const bars = $derived(barLayout(n, series.length, plotW, stack));
	const empty = $derived(!series.some((s) => s.values.some((v) => v !== null)));
	const showLegend = $derived(legend ?? series.length > 1);
	const R = 48;
	const arcs = $derived(kind === "donut" ? donutArcs(series, R) : []);
	const total = $derived(series.reduce((a, s) => a + s.values.reduce<number>((b, v) => b + (v ?? 0), 0), 0));
	const colX = (i: number) => (kind === "bar" ? PAD.left + (i + 0.5) * bars.slot : xAt(i));
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max((colX(hover) / width) * 100, 12), 88));
	// Each note sits a little above the tallest column it spans, kept inside the plot.
	const notes = $derived(
		annotations
			.filter((a) => a.from >= 0 && a.to >= a.from && a.to < n)
			.map((a) => {
				const x1 = kind === "bar" ? PAD.left + a.from * bars.slot + 2 : xAt(a.from);
				const x2 = kind === "bar" ? PAD.left + (a.to + 1) * bars.slot - 2 : xAt(a.to);
				let top = 0;
				for (let i = a.from; i <= a.to; i++) top = Math.max(top, tops ? (tops.at(-1)?.[i] ?? 0) : Math.max(0, ...series.map((s) => s.values[i] ?? 0)));
				const yLine = Math.max(PAD.top + 14, y(top) - 10);
				return { ...a, x1, x2, y: yLine };
			})
			// A note narrower than its label would lie over the bars beside it: left out (a phone's 30 days).
			.filter((a) => a.x2 - a.x1 >= a.label.length * 6),
	);

	function setHover(i: number | null) {
		if (i === hover) return;
		hover = i;
		onHover?.(i);
	}
	function move(e: PointerEvent) {
		const box = (e.currentTarget as SVGElement).getBoundingClientRect();
		setHover(hoverIndex(((e.clientX - box.left) / box.width) * width - PAD.left, n, plotW, kind));
	}
	function key(e: KeyboardEvent) {
		if (e.key === "Enter" && hover !== null) {
			e.preventDefault();
			onSelect?.(hover);
			return;
		}
		const next = chartKey(e.key, hover, n);
		if (next === null) return;
		e.preventDefault();
		setHover(next);
	}
	const dim = (s: ChartSeries) => (dimmed && dimmed !== s.id ? "is-dim" : "");
</script>

{#if kind === "donut"}
	<figure class="p-chart m-0 flex items-center gap-4 {klass}" data-chart="donut">
		<svg class="p-donut" viewBox="0 0 120 120" style="--size:{height}px" role="img" aria-label="{label}: {series.map((s, i) => `${s.label} ${Math.round((arcs[i]?.share ?? 0) * 100)}%`).join(', ')}">
			<circle class="track" cx="60" cy="60" r={R} />
			{#each series as s, i (s.id)}
				{@const a = arcs[i]!}
				{#if a.share > 0}<circle class="seg {colorClass(s, i)} {dim(s)}" cx="60" cy="60" r={R} stroke-dasharray={a.dash} stroke-dashoffset={a.offset} />{/if}
			{/each}
			<text class="val" x="60" y="62">{yFormat(total)}</text>
			<text class="sub" x="60" y="78">{label}</text>
		</svg>
		{#if showLegend}
			<div class="p-legend flex-col items-start! gap-1.5!">
				{#each series as s, i (s.id)}
					<span role="presentation" onpointerenter={() => (dimmed = s.id)} onpointerleave={() => (dimmed = null)}><span class="sw {colorClass(s, i)}"></span>{s.label}<span class="text-(--text-3)">{Math.round((arcs[i]?.share ?? 0) * 100)}%</span></span>
				{/each}
			</div>
		{/if}
	</figure>
{:else}
	<figure class="p-chart m-0 flex flex-col gap-2 {klass}" data-chart={kind} aria-busy={loading}>
		<div class="relative w-full" bind:clientWidth={width} style="height:{height}px">
			{#if loading}
				<div class="p-skel h-full w-full" aria-label="Loading {label}"></div>
			{:else}
				<!-- The svg is the chart's single Tab stop and takes the cursor keys. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<svg
					width={width}
					{height}
					viewBox="0 0 {width} {height}"
					role="img"
					aria-label={label}
					tabindex={spark || empty ? -1 : 0}
					onpointermove={spark ? undefined : move}
					onpointerleave={() => setHover(null)}
					onkeydown={key}
					onblur={() => setHover(null)}
					onclick={() => hover !== null && onSelect?.(hover)}
				>
					{#if !spark}
						{#each scale.ticks as t (t)}
							<line class={t === 0 ? "base" : "grid"} x1={PAD.left} x2={width - PAD.right} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} />
							<text class="tick" x={PAD.left - 6} y={y(t) + 4} text-anchor="end">{yFormat(t)}</text>
						{/each}
						{#if n}
							<text class="tick" x={kind === "bar" ? PAD.left : PAD.left} y={height - 4}>{xFormat(x[0]!)}</text>
							{#if n > 1}<text class="tick" x={width - PAD.right} y={height - 4} text-anchor="end">{xFormat(x[n - 1]!)}</text>{/if}
						{/if}
					{/if}
					{#if !spark && !empty}
						{#each notes as a (`${a.from}-${a.to}`)}
							<g class="y-ann" data-annotation={a.label}>
								<line x1={a.x1} x2={a.x2} y1={a.y} y2={a.y} />
								<text class="lbl" x={(a.x1 + a.x2) / 2} y={a.y - 5} text-anchor="middle">{a.label}</text>
							</g>
						{/each}
					{/if}
					{#if empty}
						<text class="lbl" x={width / 2} y={height / 2} text-anchor="middle">No data</text>
					{:else if kind === "bar"}
						{#each x as _, i (i)}
							<g class="col" class:is-hover={hover === i} class:dim={highlight.length > 0 && !highlight.includes(i)} data-col={i}>
								<rect class="hit" x={PAD.left + i * bars.slot} y={PAD.top} width={bars.slot} height={plotH} />
								{#each series as s, si (s.id)}
									{@const v = s.values[i]}
									{#if v !== null && v !== undefined}
										{@const top = tops ? tops[si]![i]! : v}
										{@const base = tops && si > 0 ? tops[si - 1]![i]! : 0}
										{@const h = Math.max(v > 0 ? 1 : 0, Math.abs(y(base) - y(top)))}
										<rect class="bar {colorClass(s, si)} {dim(s)}" x={PAD.left + bars.x(i, si)} y={Math.min(y(top), y(base))} width={bars.bar} height={h} rx="1.5" />
									{/if}
								{/each}
							</g>
						{/each}
					{:else}
						{#each series as s, si (s.id)}
							{#if kind === "area"}
								<path class="area {colorClass(s, si)} {dim(s)}" d={areaPath(tops ? tops[si]! : s.values, xAt, y, tops && si > 0 ? tops[si - 1]! : scale.domain[0] < 0 ? 0 : scale.domain[0])} />
							{/if}
							<path class="line {colorClass(s, si)} {dim(s)}" d={linePath(tops ? tops[si]! : s.values, xAt, y)} />
						{/each}
						{#each marked as i (i)}
							{@const v = series[0]?.values[i]}
							{#if v !== null && v !== undefined}<circle class="dot" cx={xAt(i)} cy={y(v)} r="4" style="--c:var(--danger)" data-marked={i} />{/if}
						{/each}
						{#if hover !== null}
							<line class="cursor" x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={PAD.top + plotH} />
							{#each series as s, si (s.id)}
								{@const v = tops ? tops[si]![hover] : s.values[hover]}
								{#if v !== null && v !== undefined}<circle class="dot {colorClass(s, si)}" cx={xAt(hover)} cy={y(v)} r="4" />{/if}
							{/each}
						{/if}
					{/if}
				</svg>
				{#if hover !== null && !spark}
					<div class="p-chart-tip is-open" style="left:{tipLeft}%;top:0;transform:translateX(-50%)" role="status">
						{#if tooltip}
							{@render tooltip(hover)}
						{:else}
							<div class="t">{xFormat(x[hover]!)}{marked.includes(hover) ? `, ${markedLabel}` : ""}</div>
							{#each series as s, si (s.id)}
								{@const v = s.values[hover]}
								<div class="r"><span class="k" style="background:var(--chart-{s.color ?? (si % 8) + 1})"></span><b>{v === null || v === undefined ? "None" : yFormat(v)}</b><span>{s.label}</span></div>
							{/each}
						{/if}
					</div>
				{/if}
			{/if}
		</div>
		{#if showLegend && !spark}
			<figcaption class="p-legend flex-wrap">
				{#each series as s, si (s.id)}
					<span role="presentation" onpointerenter={() => (dimmed = s.id)} onpointerleave={() => (dimmed = null)}><span class="sw {colorClass(s, si)}"></span>{s.label}</span>
				{/each}
			</figcaption>
		{/if}
	</figure>
{/if}

<style>
	.y-ann line {
		stroke: var(--text-3);
		stroke-width: 1;
		shape-rendering: crispEdges;
	}
	.y-ann text {
		pointer-events: none;
	}
</style>

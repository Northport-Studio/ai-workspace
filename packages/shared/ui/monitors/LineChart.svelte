<script lang="ts" module>
	/** One line: its name (said in the legend and the tooltip) and a value per point of `labels`. Null: no value there. */
	export interface ChartSeries {
		name: string;
		values: (number | null)[];
	}
</script>

<script lang="ts">
	interface Props {
		/** The x positions, oldest first: dates, hours, names. */
		labels: string[];
		series: ChartSeries[];
		/** What the chart shows, for assistive technology and as its name. */
		label: string;
		/** Says a value: `(v) => "€1,284"`. */
		format?: (value: number) => string;
		height?: number;
		/** Points to mark (outliers, slow runs), by index: drawn as dots in the danger text colour, with their word in the tooltip. */
		marked?: number[];
		/** The word for a marked point in its tooltip ("slow"). */
		markedLabel?: string;
	}

	let { labels, series, label, format = (v) => v.toLocaleString(), height = 160, marked = [], markedLabel = "flagged" }: Props = $props();

	/** Lines take the person colours in a fixed order: the first series always the first colour. */
	const STROKE = ["text-info", "text-avatar-2", "text-avatar-3", "text-avatar-4", "text-avatar-5", "text-avatar-6"];
	const WIDTH = 600;
	const PAD = { top: 12, right: 8, bottom: 22, left: 8 };

	let width = $state(WIDTH);
	const shown = $derived(series.slice(0, STROKE.length));
	const all = $derived(shown.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v))));
	const top = $derived(Math.max(...all, 0) || 1);
	const bottom = $derived(Math.min(0, ...all));
	const x = (i: number) => PAD.left + (labels.length > 1 ? (i / (labels.length - 1)) * (width - PAD.left - PAD.right) : (width - PAD.left - PAD.right) / 2);
	const y = (v: number) => PAD.top + (1 - (v - bottom) / (top - bottom || 1)) * (height - PAD.top - PAD.bottom);
	const path = (values: (number | null)[]) => {
		let d = "";
		let pen = false;
		values.forEach((v, i) => {
			if (v === null || !Number.isFinite(v)) return void (pen = false);
			d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
			pen = true;
		});
		return d;
	};

	let hover = $state<number | null>(null);
	function move(event: PointerEvent) {
		if (labels.length === 0) return;
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const at = ((event.clientX - box.left) / box.width) * width;
		hover = Math.min(labels.length - 1, Math.max(0, Math.round(((at - PAD.left) / (width - PAD.left - PAD.right)) * (labels.length - 1))));
	}
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max((x(hover) / width) * 100, 12), 88));
</script>

<figure class="relative m-0 flex min-w-0 flex-col gap-2" data-line-chart={label}>
	<div class="relative w-full" bind:clientWidth={width} style="height:{height}px">
		<svg width={width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={label} class="block overflow-visible" onpointermove={move} onpointerleave={() => (hover = null)}>
			<line x1={PAD.left} x2={width - PAD.right} y1={y(bottom) + 0.5} y2={y(bottom) + 0.5} class="stroke-line" stroke-width="1" />
			{#if all.length}
				<line x1={PAD.left} x2={width - PAD.right} y1={y(top) + 0.5} y2={y(top) + 0.5} class="stroke-line" stroke-width="1" stroke-dasharray="2 4" />
			{/if}
			{#each shown as s, si (s.name)}
				<path d={path(s.values)} fill="none" stroke="currentColor" class={STROKE[si]} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
			{/each}
			{#each marked as i (i)}
				{@const v = shown[0]?.values[i]}
				{#if v !== null && v !== undefined}<circle cx={x(i)} cy={y(v)} r="4" class="fill-danger stroke-surface" stroke-width="2" data-marked={i} />{/if}
			{/each}
			{#if hover !== null}
				<line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={height - PAD.bottom} class="stroke-line-strong" stroke-width="1" />
				{#each shown as s, si (s.name)}
					{@const v = s.values[hover]}
					{#if v !== null && v !== undefined}<circle cx={x(hover)} cy={y(v)} r="4" fill="currentColor" class={`${STROKE[si]} stroke-surface`} stroke-width="2" />{/if}
				{/each}
			{/if}
			{#if labels.length}
				<text x={PAD.left} y={height - 4} class="fill-fg-muted text-small">{labels[0]}</text>
				{#if labels.length > 1}<text x={width - PAD.right} y={height - 4} text-anchor="end" class="fill-fg-muted text-small">{labels[labels.length - 1]}</text>{/if}
			{/if}
		</svg>
		{#if hover !== null}
			<div class="pointer-events-none absolute top-0 z-10 flex -translate-x-1/2 flex-col gap-0.5 rounded-control border border-line bg-surface px-2 py-1 text-small shadow-overlay" style="left:{tipLeft}%" role="status">
				<span class="text-fg-muted">{labels[hover]}{marked.includes(hover) ? `, ${markedLabel}` : ""}</span>
				{#each shown as s (s.name)}
					{@const v = s.values[hover]}
					<span class="text-fg">{shown.length > 1 ? `${s.name}: ` : ""}{v === null || v === undefined ? "None" : format(v)}</span>
				{/each}
			</div>
		{/if}
	</div>
	{#if shown.length > 1}
		<figcaption class="flex flex-wrap gap-3 text-small text-fg-muted">
			{#each shown as s, si (s.name)}<span class="inline-flex items-center gap-1.5"><span class="h-0.5 w-4 bg-current {STROKE[si]}" aria-hidden="true"></span><span class="text-fg-muted">{s.name}</span></span>{/each}
		</figcaption>
	{/if}
</figure>

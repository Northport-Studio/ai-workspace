<script lang="ts">
	interface Props {
		/** Readings, oldest first. Fewer than two draws an empty baseline. */
		points: number[];
		/** What is plotted, for assistive technology: "CPU over the last two minutes". */
		label: string;
		/** The value at the top of the plot. Omit to fit the largest reading. */
		max?: number;
		/** Says a reading in words under the pointer: `(v) => "38%"`. */
		format?: (value: number) => string;
		width?: number;
		height?: number;
		/** The numbers are old: the line goes grey. */
		stale?: boolean;
		/** The period before, point for point: a dashed grey line behind. */
		previous?: number[];
	}

	let { points, label, max, format = (value) => String(Math.round(value)), width = 96, height = 28, stale = false, previous }: Props = $props();

	const PAD = 4;
	const top = $derived(Math.max(max ?? 0, ...points, ...(previous ?? []), Number.EPSILON));
	const coords = $derived(
		points.map((value, i) => ({
			x: PAD + (points.length > 1 ? (i / (points.length - 1)) * (width - PAD * 2) : 0),
			y: height - PAD - (Math.min(Math.max(value, 0), top) / top) * (height - PAD * 2),
			value,
		})),
	);
	const before = $derived(
		previous && previous.length > 1
			? previous.map((value, i) => `${i ? "L" : "M"}${(PAD + (i / (previous.length - 1)) * (width - PAD * 2)).toFixed(1)} ${(height - PAD - (Math.min(Math.max(value, 0), top) / top) * (height - PAD * 2)).toFixed(1)}`).join(" ")
			: "",
	);
	const line = $derived(coords.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" "));
	const area = $derived(coords.length > 1 ? `${line} L${coords[coords.length - 1]!.x.toFixed(1)} ${height - PAD} L${coords[0]!.x.toFixed(1)} ${height - PAD} Z` : "");
	const last = $derived(coords[coords.length - 1] ?? null);

	/** The reading under the pointer. */
	let hover = $state<number | null>(null);
	const shown = $derived(hover !== null ? (coords[hover] ?? null) : null);

	function move(event: PointerEvent) {
		if (coords.length < 2) return;
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const x = ((event.clientX - box.left) / box.width) * width;
		hover = Math.min(coords.length - 1, Math.max(0, Math.round(((x - PAD) / (width - PAD * 2)) * (coords.length - 1))));
	}
</script>

<span class={["relative inline-flex flex-none", stale ? "text-(--text-2)" : "text-fg"]} style="width:{width}px;height:{height}px" data-sparkline={label}>
	<svg {width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={`${label}${last ? `: ${format(last.value)} now` : ""}`} class="overflow-visible" onpointermove={move} onpointerleave={() => (hover = null)}>
		<line x1={PAD} y1={height - PAD + 0.5} x2={width - PAD} y2={height - PAD + 0.5} class="stroke-line" stroke-width="1" />
		{#if before}<path d={before} fill="none" class="stroke-(--track)" stroke-width="1.5" stroke-dasharray="3 3" />{/if}
		{#if coords.length > 1}
			<path d={area} fill="currentColor" opacity="0.1" />
			<path d={line} fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
		{/if}
		{#if shown}
			<line x1={shown.x} y1={PAD} x2={shown.x} y2={height - PAD} class="stroke-line-strong" stroke-width="1" />
			<circle cx={shown.x} cy={shown.y} r="4" fill="currentColor" class="stroke-surface" stroke-width="2" />
		{:else if last}
			<circle cx={last.x} cy={last.y} r="4" fill="currentColor" class="stroke-surface" stroke-width="2" />
		{/if}
	</svg>
	{#if shown}
		<span class="pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-(--r-2) border border-line bg-(--panel) px-2 py-0.5 text-(length:--text-sm)/(--lh) tabular-nums text-fg shadow-overlay" style="left:{shown.x}px">{format(shown.value)}</span>
	{/if}
</span>

<script lang="ts">
	interface Props {
		/** One label per bar: hours, days, names. */
		labels: string[];
		values: (number | null)[];
		/** What the chart shows, for assistive technology and as its name. */
		label: string;
		format?: (value: number) => string;
		height?: number;
		/** Bars to stress (the ones the card is about), by index; the rest are grey. Empty: every bar in the chart colour. */
		highlight?: number[];
	}

	let { labels, values, label, format = (v) => v.toLocaleString(), height = 160, highlight = [] }: Props = $props();

	const PAD = { top: 8, bottom: 22 };
	let width = $state(600);
	const top = $derived(Math.max(...values.map((v) => v ?? 0), 0) || 1);
	const slot = $derived(values.length ? width / values.length : width);
	const bar = $derived(Math.max(2, Math.min(28, slot - 2)));
	const plot = $derived(height - PAD.top - PAD.bottom);
	let hover = $state<number | null>(null);
	const tone = (i: number) => (highlight.length === 0 || highlight.includes(i) ? "fill-info" : "fill-line-strong");
</script>

<figure class="relative m-0 flex min-w-0 flex-col" data-bar-chart={label}>
	<div class="relative w-full" bind:clientWidth={width} style="height:{height}px">
		<svg width={width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={label} class="block" onpointerleave={() => (hover = null)}>
			<line x1="0" x2={width} y1={height - PAD.bottom + 0.5} y2={height - PAD.bottom + 0.5} class="stroke-line" stroke-width="1" />
			{#each values as v, i (i)}
				{@const h = v === null ? 0 : Math.max(v > 0 ? 2 : 0, (v / top) * plot)}
				{@const bx = i * slot + (slot - bar) / 2}
				<!-- The hit area is the whole slot, taller than the bar. -->
				<rect x={i * slot} y={PAD.top} width={slot} height={plot} fill="transparent" onpointerenter={() => (hover = i)} role="presentation" />
				<path
					d="M{bx} {height - PAD.bottom} V{height - PAD.bottom - h + Math.min(4, h)} q0 -{Math.min(4, h)} {Math.min(4, bar / 2)} -{Math.min(4, h)} H{bx + bar - Math.min(4, bar / 2)} q{Math.min(4, bar / 2)} 0 {Math.min(4, bar / 2)} {Math.min(4, h)} V{height - PAD.bottom} Z"
					class={hover === i ? "fill-fg" : tone(i)}
					pointer-events="none"
				/>
			{/each}
			{#if labels.length}
				<text x="0" y={height - 4} class="fill-fg-muted text-small">{labels[0]}</text>
				{#if labels.length > 1}<text x={width} y={height - 4} text-anchor="end" class="fill-fg-muted text-small">{labels[labels.length - 1]}</text>{/if}
			{/if}
		</svg>
		{#if hover !== null}
			<div class="pointer-events-none absolute top-0 z-10 flex -translate-x-1/2 flex-col rounded-control border border-line bg-surface px-2 py-1 text-small shadow-overlay" style="left:{Math.min(Math.max(((hover + 0.5) * slot * 100) / width, 12), 88)}%" role="status">
				<span class="text-fg-muted">{labels[hover]}</span>
				<span class="text-fg">{values[hover] === null ? "None" : format(values[hover]!)}</span>
			</div>
		{/if}
	</div>
</figure>

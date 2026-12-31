<script lang="ts" module>
	export interface KpiDelta {
		/** "+12%", "−3.1 pts", "No change". */
		text: string;
		dir: "up" | "down" | "flat";
		/** Green when better, red when worse; null with nothing to compare. */
		tone: "good" | "bad" | null;
	}
</script>

<script lang="ts">
	// Pane's KPI tile (`.p-stat`, W41): a label, the value, its change against the period before and a sparkline.
	// With `onclick` the tile is a button that filters what is under it; `active` marks it chosen.
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		label: string;
		value: string;
		/** After the value, smaller ("min", "runs"). */
		unit?: string;
		icon?: IconName;
		delta?: KpiDelta | null;
		/** What the delta is against ("vs the 30 days before"). */
		compare?: string;
		/** The daily values; the last is marked. Fewer than two: no sparkline. */
		spark?: number[];
		active?: boolean;
		onclick?: () => void;
		class?: string;
	}

	let { label, value, unit, icon, delta = null, compare, spark = [], active = false, onclick, class: klass = "" }: Props = $props();

	const W = 96;
	const H = 36;
	const points = $derived.by(() => {
		if (spark.length < 2) return [];
		const max = Math.max(...spark);
		const min = Math.min(...spark);
		const span = max - min || 1;
		return spark.map((v, i) => [(i / (spark.length - 1)) * W, H - 3 - ((v - min) / span) * (H - 6)] as const);
	});
	const line = $derived(points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "));
	const last = $derived(points.at(-1));
	const deltaIcon = $derived<IconName>(delta?.dir === "up" ? "arrow-up" : delta?.dir === "down" ? "arrow-down" : "minus");
	const said = $derived([label, `${value}${unit ? ` ${unit}` : ""}`, delta ? `${delta.text}${compare ? ` ${compare}` : ""}` : ""].filter(Boolean).join(", "));
</script>

{#snippet body()}
	<span class="p-stat-label">{#if icon}<Icon name={icon} class="p-i" />{/if}{label}</span>
	<span class="p-stat-value p-num y-col1">{value}{#if unit}<small>{unit}</small>{/if}</span>
	<!-- The delta stays under the value; with no sparkline beside it, it has the tile's whole width. -->
	{#if delta}
		<span class={cx("p-stat-delta y-delta", delta.tone, !points.length && "y-wide")}><Icon name={deltaIcon} class="p-i" /><b>{delta.text}</b>{#if compare}<span class="truncate">{compare}</span>{/if}</span>
	{:else}
		<span class={cx("p-stat-delta y-delta", !points.length && "y-wide")}><span class="truncate">{compare ? "Nothing to compare" : ""}</span></span>
	{/if}
	{#if points.length}
		<svg class="p-spark" viewBox="0 0 {W} {H}" aria-hidden="true">
			<polyline class="ln" points={line} />
			{#if last}<circle class="cur" cx={last[0]} cy={last[1]} r="3" />{/if}
		</svg>
	{/if}
{/snippet}

{#if onclick}
	<button type="button" class={cx("p-stat y-kpi text-left", active && "is-active", klass)} aria-pressed={active} aria-label={said} {onclick} data-kpi={label}>
		{@render body()}
	</button>
{:else}
	<div class={cx("p-stat", klass)} role="group" aria-label={said} data-kpi={label}>{@render body()}</div>
{/if}

<style>
	.y-col1 {
		grid-column: 1;
	}
	.y-delta {
		grid-column: 1;
		grid-row: 3;
		min-width: 0;
		overflow: hidden;
	}
	.y-delta.y-wide {
		grid-column: 1 / -1;
	}
	.y-kpi {
		font: inherit;
		color: inherit;
		border: 0;
		cursor: default;
	}
	.y-kpi:hover {
		box-shadow: var(--shadow-2), 0 0 0 1px var(--line-strong);
	}
	.y-kpi.is-active {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.y-kpi:focus-visible {
		outline: none;
		box-shadow: var(--focus);
	}
</style>

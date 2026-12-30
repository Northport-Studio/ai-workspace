<script lang="ts">
	/* A KPI tile (Pane `.p-stat`, in a `.p-stats` grid): the label, the number, its change on the period before, and a spark line. */
	import type { Snippet } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import { sparkPath, statDelta } from "./stat.ts";

	interface Props {
		label: string;
		value: string;
		icon?: IconName;
		/** The change: this period against the one before. */
		current?: number;
		previous?: number;
		kind?: "percent" | "points" | "count";
		good?: "up" | "down" | "neither";
		/** After the change: "was 120", "of 40". */
		note?: string;
		/** Per day, oldest first: the spark line. */
		points?: number[];
		/** In place of the change line (a link, "Nobody waiting"). */
		children?: Snippet;
	}

	let { label, value, icon, current, previous, kind, good, note, points, children }: Props = $props();
	const delta = $derived(current !== undefined && previous !== undefined ? statDelta(current, previous, { kind, good }) : null);
	const spark = $derived(points ? sparkPath(points) : null);
	const ARROW = { up: "arrow-up", down: "arrow-down" } as const;
</script>

<div class="p-stat" data-stat={label}>
	<span class="p-stat-label">{#if icon}<Icon name={icon} class="p-i" />{/if}{label}</span>
	<span class="p-stat-value">{value}</span>
	{#if children}
		<span class="p-stat-delta">{@render children()}</span>
	{:else if delta || note}
		<span class={["p-stat-delta", delta?.tone]} title={delta?.said}>
			{#if delta}
				{#if delta.dir === "up" || delta.dir === "down"}<Icon name={ARROW[delta.dir]} class="p-i" />{/if}
				<b aria-label={delta.said}>{delta.text}</b>
			{/if}
			{#if note}<span>{note}</span>{/if}
		</span>
	{/if}
	{#if spark}
		<svg class="p-spark" viewBox="0 0 96 36" aria-hidden="true">
			<path class="ln" d={spark.d} />
			<circle class="cur" cx={spark.last.x} cy={spark.last.y} r="3" />
		</svg>
	{/if}
</div>

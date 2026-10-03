<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** What is measured: "CPU", "Memory". The accessible name. */
		label: string;
		/** How full, 0–1. Null when there is nothing to compare with (no limit): the track stays empty. */
		value: number | null;
		/** The reading in words, shown after the bar: "1.2 of 4 GB", "38%". */
		text?: string;
		/** Show the label in front of the bar. Off when a heading already says it. */
		showLabel?: boolean;
		/** The numbers are old (the runner is away): everything goes grey. */
		stale?: boolean;
	}

	let { label, value, text, showLabel = false, stale = false }: Props = $props();

	const fraction = $derived(value === null || Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value)));
	/** Severity rides on the fill: calm below 75%, a warning to 90%, then critical. The words beside it say the same. */
	const level = $derived(stale || value === null ? "none" : fraction >= 0.9 ? "critical" : fraction >= 0.75 ? "warning" : "ok");
	const FILL = { none: "bg-fg-7", ok: "bg-accent", warning: "bg-amber-solid", critical: "bg-red-solid" };
	const TRACK = { none: "bg-line-soft", ok: "bg-accent/18", warning: "bg-amber-tint/18", critical: "bg-red-tint/18" };
</script>

<div class={cx("flex min-w-0 items-center gap-[8px] font-mono text-[11px]", stale ? "text-fg-6" : "text-fg-3")} data-meter={label} data-level={level}>
	{#if showLabel}<span class="w-[30px] flex-none text-[10px] text-fg-5">{label}</span>{/if}
	<div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-valuetext={text} class={cx("h-[4px] min-w-[36px] flex-1 overflow-hidden rounded-[2px]", TRACK[level])}>
		<div class={cx("h-full rounded-[2px] transition-[width] duration-300", FILL[level])} style="width:{fraction * 100}%"></div>
	</div>
	{#if text}
		<span class="flex-none whitespace-nowrap tabular-nums">
			{text}{#if level === "warning" || level === "critical"}<span class={cx("pl-[5px]", level === "critical" ? "text-red-text" : "text-amber")}>{level === "critical" ? "● near limit" : "▲ high"}</span>{/if}
		</span>
	{/if}
</div>

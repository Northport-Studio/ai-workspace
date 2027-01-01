<script lang="ts">
	/**
	 * A view's `stat`: one number that matters, its label, how it moved and a trend line. Stateless: it draws what it is
	 * given; the view binds the values.
	 */
	import { formatValue, sparkPoints } from "../../src/view/index.ts";
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		value: unknown;
		/** How numbers read: `number`, `percent`, `money`, `bytes`, or `text` as given. */
		format?: "number" | "percent" | "money" | "bytes" | "text";
		/** The change: a number (signed) or words ("+3 this week"). */
		delta?: unknown;
		/** Which way is good: an increase shows green with `up` (the default), red with `down`. */
		good?: "up" | "down";
		/** Readings, oldest first, drawn as a line under the number. */
		trend?: number[];
		caption?: string;
		href?: string;
	}

	let { label, value, format = "number", delta, good = "up", trend = [], caption, href }: Props = $props();

	const fmt = (v: unknown) => (typeof v === "number" && format !== "text" ? formatValue(v, format) : v === undefined || v === null || v === "" ? "None" : String(v));
	const deltaText = $derived(typeof delta === "number" ? `${delta > 0 ? "↑" : delta < 0 ? "↓" : "→"} ${fmt(Math.abs(delta))}` : delta === undefined || delta === null || delta === "" ? "" : String(delta));
	const direction = $derived(typeof delta === "number" ? Math.sign(delta) : /^\s*[+↑]/.test(String(delta ?? "")) ? 1 : /^\s*[-−↓]/.test(String(delta ?? "")) ? -1 : 0);
	const tone = $derived(direction === 0 ? "text-(--text-2)" : direction > 0 === (good === "up") ? "text-ok-text" : "text-danger-text");
	const points = $derived(trend.length > 1 ? sparkPoints(trend, 120, 28) : "");
</script>

<svelte:element this={href ? "a" : "div"} {href} class={cx("flex min-w-0 flex-col gap-1 rounded-(--r-3) border border-line bg-(--panel) p-3", href && "hover:bg-(--hover)")} data-view-stat>
	<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{label}</span>
	<span class="flex min-w-0 flex-wrap items-baseline gap-x-2">
		<span class="text-h2 font-semibold tabular-nums">{fmt(value)}</span>
		{#if deltaText}<span class={cx("text-(length:--text-sm)/(--lh) tabular-nums", tone)}>{deltaText}</span>{/if}
	</span>
	{#if points}
		<svg class="h-7 w-full text-accent" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" /></svg>
	{/if}
	{#if caption}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{caption}</span>{/if}
</svelte:element>

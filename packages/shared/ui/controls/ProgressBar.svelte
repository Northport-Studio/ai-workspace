<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Fraction done, 0–1. */
		value: number;
		/** `paper` on light documents (spec criteria); `dark` on dark surfaces. */
		tone?: "paper" | "dark";
		/** Text after the bar, e.g. `3 of 5 criteria`. */
		label?: string;
	}

	let { value, tone = "paper", label }: Props = $props();

	const pct = $derived(Math.round(Math.min(1, Math.max(0, value)) * 100));
</script>

<div class="flex items-center gap-2.5 text-small text-fg-muted">
	<div
		role="progressbar"
		aria-label={label ?? "Progress"}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuenow={pct}
		class={cx("h-1 flex-1 overflow-hidden rounded-full", tone === "paper" ? "bg-surface-active" : "bg-line")}
	>
		<div class="h-1 bg-accent-text" style="width:{pct}%"></div>
	</div>
	{#if label}<span class="flex-none whitespace-nowrap">{label}</span>{/if}
</div>

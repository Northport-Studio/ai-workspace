<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Fraction done, 0–1. */
		value: number;
		/** `paper` on light documents (spec criteria); `dark` on dark surfaces. */
		tone?: "paper" | "dark";
		/** Mono text after the bar, e.g. `3 / 5 criteria`. */
		label?: string;
	}

	let { value, tone = "paper", label }: Props = $props();

	const pct = $derived(Math.round(Math.min(1, Math.max(0, value)) * 100));
</script>

<div class={cx("flex items-center gap-[10px] font-mono text-small", tone === "paper" ? "text-fg-muted" : "text-fg-muted")}>
	<div
		role="progressbar"
		aria-label={label ?? "Progress"}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuenow={pct}
		class={cx("h-[4px] flex-1 rounded-control", tone === "paper" ? "bg-surface-hover" : "bg-line")}
	>
		<div class={cx("h-[4px] rounded-control transition-[width] duration-200", tone === "paper" ? "bg-accent-hover" : "bg-accent")} style="width:{pct}%"></div>
	</div>
	{#if label}<span class="flex-none whitespace-nowrap">{label}</span>{/if}
</div>

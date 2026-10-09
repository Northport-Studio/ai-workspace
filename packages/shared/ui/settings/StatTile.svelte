<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Sentence case, no colon: "CPU", "Memory", "Network". */
		label: string;
		/** The reading: "38%", "1.2 GB". "None" when there is none. */
		value: string;
		/** A quieter line under it: "of 4 GB limit", "↓ 1.2 GB  ↑ 340 MB". */
		detail?: string;
		/** The numbers are old (the runner is away). */
		stale?: boolean;
		/** Beside the value: a sparkline. */
		trend?: Snippet;
		/** Under everything: a meter. */
		children?: Snippet;
	}

	let { label, value, detail, stale = false, trend, children }: Props = $props();
</script>

<div class="flex min-w-0 flex-col gap-1 rounded-panel border border-line bg-surface px-4 py-3" data-stat={label} data-stale={stale || undefined}>
	<span class="text-small text-fg-muted">{label}</span>
	<div class="flex min-w-0 items-center justify-between gap-2">
		<span class={cx("flex-none whitespace-nowrap text-h3 font-semibold", stale ? "text-fg-muted" : "text-fg")}>{value}</span>
		{#if trend}{@render trend()}{/if}
	</div>
	{#if detail}<span class="text-small text-fg-muted">{detail}</span>{/if}
	{#if children}{@render children()}{/if}
</div>

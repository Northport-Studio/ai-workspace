<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Sentence case, no colon: "CPU", "Memory", "Network". */
		label: string;
		/** The reading: "38%", "1.2 GB". "—" when there is none. */
		value: string;
		/** A quieter line under it: "of 4 GB · limit", "↓ 1.2 GB  ↑ 340 MB". */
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

<div class="flex min-w-0 flex-col gap-[6px] rounded-[10px] border border-line bg-surface px-[12px] py-[10px]" data-stat={label} data-stale={stale || undefined}>
	<span class="text-[11.5px] text-fg-4">{label}</span>
	<div class="flex min-w-0 items-end justify-between gap-[8px]">
		<span class={cx("flex-none whitespace-nowrap text-[19px] font-semibold leading-[1.15] tracking-[-0.01em]", stale ? "text-fg-5" : "text-fg")}>{value}</span>
		{#if trend}{@render trend()}{/if}
	</div>
	{#if detail}<span class="font-mono text-[10.5px] leading-[1.4] text-fg-5">{detail}</span>{/if}
	{#if children}{@render children()}{/if}
</div>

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
		/** The tile picks something (the metric a chart shows): it is a button, filled while `selected`. */
		onselect?: () => void;
		selected?: boolean;
	}

	let { label, value, detail, stale = false, trend, children, onselect, selected = false }: Props = $props();
</script>

{#snippet body()}
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{label}</span>
	<div class="flex min-w-0 items-center justify-between gap-2">
		<span class={cx("flex-none whitespace-nowrap text-h3 font-semibold", stale ? "text-(--text-2)" : "text-fg")}>{value}</span>
		{#if trend}{@render trend()}{/if}
	</div>
	{#if detail}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{detail}</span>{/if}
	{#if children}{@render children()}{/if}
{/snippet}

{#if onselect}
	<button
		type="button"
		class={cx("flex min-w-0 cursor-pointer flex-col gap-1 rounded-(--r-3) border px-4 py-3 text-left transition-colors duration-150", selected ? "border-line-strong bg-(--press)" : "border-line bg-(--panel) hover:bg-(--hover)")}
		aria-pressed={selected}
		data-stat={label}
		data-stale={stale || undefined}
		onclick={onselect}>{@render body()}</button
	>
{:else}
	<div class="flex min-w-0 flex-col gap-1 rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-stat={label} data-stale={stale || undefined}>{@render body()}</div>
{/if}

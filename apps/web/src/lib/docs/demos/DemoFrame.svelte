<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** What the last action did; read out by screen readers as it changes. */
		said: string;
		onreset: () => void;
		children: Snippet;
	}

	let { title, said, onreset, children }: Props = $props();
</script>

<!-- The frame every docs demo sits in: what it is, that it runs on sample data, and what just happened. -->
<div class="flex flex-col gap-[10px] rounded-[14px] border border-line bg-surface p-[10px]">
	<div class="flex items-center gap-[10px] px-[4px]">
		<span class="font-mono text-[10.5px] font-medium uppercase tracking-[.08em] text-accent">Demo</span>
		<span class="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{title}</span>
		<button type="button" class="rounded-[6px] px-[8px] py-[3px] text-[12px] text-fg-4 hover:bg-hover hover:text-fg" onclick={onreset}>Reset</button>
	</div>
	{@render children()}
	<p class="m-0 flex gap-[8px] px-[4px] text-[12.5px] leading-[1.5] text-fg-3" aria-live="polite">
		<span class="flex-none text-fg-5">Runs on sample data ·</span>
		<span class="min-w-0">{said}</span>
	</p>
</div>

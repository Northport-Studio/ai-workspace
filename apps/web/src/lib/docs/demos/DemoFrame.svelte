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
<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) p-[10px]">
	<div class="flex items-center gap-[10px] px-[4px]">
		<span class="font-mono text-(length:--text-sm)/(--lh) font-medium text-accent-text">Demo</span>
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-fg">{title}</span>
		<button type="button" class="rounded-(--r-2) px-[8px] py-[3px] text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" onclick={onreset}>Reset</button>
	</div>
	{@render children()}
	<p class="m-0 flex gap-[8px] px-[4px] text-(length:--text-sm)/(--lh) text-(--text-2)" aria-live="polite">
		<span class="flex-none text-(--text-2)">Runs on sample data ·</span>
		<span class="min-w-0">{said}</span>
	</p>
</div>

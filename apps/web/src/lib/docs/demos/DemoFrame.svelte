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
<div class="flex flex-col gap-[10px] rounded-panel border border-line bg-surface p-[10px]">
	<div class="flex items-center gap-[10px] px-[4px]">
		<span class="font-mono text-small font-medium text-accent-text">Demo</span>
		<span class="min-w-0 flex-1 truncate text-small font-medium text-fg">{title}</span>
		<button type="button" class="rounded-control px-[8px] py-[3px] text-small text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={onreset}>Reset</button>
	</div>
	{@render children()}
	<p class="m-0 flex gap-[8px] px-[4px] text-small text-fg-muted" aria-live="polite">
		<span class="flex-none text-fg-muted">Runs on sample data ·</span>
		<span class="min-w-0">{said}</span>
	</p>
</div>

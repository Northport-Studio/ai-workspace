<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Component name as exported from the shared UI package. */
		name: string;
		note?: string;
		/** Surface the demo sits on. */
		surface?: "dark" | "deep" | "paper" | "canvas";
		/** Stack demo items vertically instead of wrapping in a row. */
		column?: boolean;
		children: Snippet;
	}

	let { name, note, surface = "dark", column = false, children }: Props = $props();

	const SURFACES = {
		dark: "bg-surface-2",
		deep: "bg-bg-deep",
		paper: "bg-paper text-ink paper",
		canvas: "bg-bg canvas-dots",
	};
</script>

<section id={name} class="flex min-w-0 scroll-mt-[20px] flex-col gap-[8px]" data-component={name}>
	<div class="flex items-baseline gap-[10px]">
		<h3 class="m-0 font-mono text-[12.5px] font-semibold text-fg">{name}</h3>
		{#if note}<span class="text-[12px] text-fg-4">{note}</span>{/if}
	</div>
	<div class="flex gap-[12px] overflow-x-auto rounded-[12px] border border-line p-[16px] {SURFACES[surface]} {column ? 'flex-col items-stretch' : 'flex-wrap items-center'}">
		{@render children()}
	</div>
</section>

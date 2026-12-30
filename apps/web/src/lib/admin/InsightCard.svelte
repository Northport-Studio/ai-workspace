<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** Beside the title: a legend, a switch, a link. */
		aside?: Snippet;
		children: Snippet;
		/** Its rows reach the card's edges (a list with its own padding). */
		flush?: boolean;
	}

	let { title, aside, children, flush = false }: Props = $props();
</script>

<section class="flex min-w-0 flex-col gap-3 rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" class:pb-0={flush} data-insight={title}>
	<div class="flex min-w-0 flex-wrap items-center gap-2">
		<h3 class="m-0 min-w-0 flex-1 text-(length:--text-md)/(--lh) font-semibold text-fg">{title}</h3>
		{#if aside}<div class="flex min-w-0 max-w-full flex-wrap items-center gap-3">{@render aside()}</div>{/if}
	</div>
	{@render children()}
</section>

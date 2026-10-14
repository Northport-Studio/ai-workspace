<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** At the right of the heading: a count ("4 of 9 steps done"), a state, a link or one or two small buttons. */
		aside?: Snippet;
		/** Rows that reach the card's edges (a list of rows with their own padding) instead of padded content. */
		flush?: boolean;
		/** The address names the card (`#context`). */
		id?: string;
		children: Snippet;
		data?: Record<string, string | undefined>;
	}

	let { title, aside, flush = false, id, children, data = {} }: Props = $props();
</script>

<!-- One card of a page made of cards (a project's Spec, Progress, Context, Changes, Git): a heading with what it counts or offers, then its content. -->
<section {id} class="flex min-w-0 scroll-mt-4 flex-col rounded-panel border border-line bg-surface" aria-label={title} data-page-card {...data}>
	<div class="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0 border-b border-line py-1 pl-4 pr-2">
		<h2 class="m-0 min-w-0 max-w-full flex-[1_0_auto] text-body font-bold text-fg">{title}</h2>
		{#if aside}<span class="flex min-w-0 max-w-full flex-none flex-wrap items-center gap-x-2 gap-y-0.5 pr-2 text-small text-fg-muted" data-page-card-aside>{@render aside()}</span>{/if}
	</div>
	<div class={["flex min-w-0 flex-col", flush ? "py-1" : "gap-3 p-4"]}>{@render children()}</div>
</section>

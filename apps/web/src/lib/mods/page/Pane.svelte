<script lang="ts">
	/*
	 * One box of the mod page's columns, as the prototype's `.pane`: a title with a quiet note on its right, and what
	 * it holds under it.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** The quiet words on the title's right: `~90 tokens`, `checked 20 runs`. */
		note?: string;
		/** Beside the title, before the note: a tag or a count. */
		badge?: Snippet;
		children: Snippet;
		[data: `data-${string}`]: string | undefined;
	}
	let { title, note, badge, children, ...data }: Props = $props();
</script>

<section class="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-bg p-4" {...data}>
	<h3 class="m-0 flex flex-wrap items-center gap-2 text-(length:--text-md)/(--lh) font-semibold">
		<span>{title}</span>
		{#if badge}{@render badge()}{/if}
		{#if note}<span class="ml-auto text-(length:--text-sm)/(--lh) font-normal text-(--text-2)">{note}</span>{/if}
	</h3>
	{@render children()}
</section>

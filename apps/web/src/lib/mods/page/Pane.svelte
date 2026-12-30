<script lang="ts">
	/*
	 * One box of the mod page's columns, as Pane's card (`.p-card`): a head with the title and a quiet note on its
	 * right, and what it holds under it.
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

<section class="p-card mod-pane" {...data}>
	<h3 class="p-card-head">
		<span class="p-ell">{title}</span>
		{#if badge}{@render badge()}{/if}
		{#if note}<span class="p-c3 p-sm mod-pane-note p-ell">{note}</span>{/if}
	</h3>
	<div class="p-card-body p-vstack mod-pane-body">{@render children()}</div>
</section>

<style>
	.mod-pane-note {
		margin-left: auto;
		font-weight: 400;
	}
	.mod-pane-body {
		gap: var(--s3);
	}
	h3 {
		margin: 0;
		font-size: var(--text-md);
	}
</style>

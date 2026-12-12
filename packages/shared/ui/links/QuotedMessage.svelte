<script lang="ts">
	/*
	 * The message a reply quotes, above the reply's text: who wrote it, where and when (`Mara Lind in #launch · 2h
	 * ago`), and its first lines. It opens the quoted message. In a composer it can be taken off.
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		author: string;
		/** `#launch`, `Mara Lind`. */
		where?: string;
		/** `2h ago`. */
		when?: string;
		excerpt: string;
		href?: string | null;
		/** Still being read. */
		loading?: boolean;
		/** It could not be read (deleted, or not the reader's to see). */
		missing?: boolean;
		/** In a composer: stop quoting it. */
		onremove?: () => void;
	}

	let { author, where, when, excerpt, href = null, loading = false, missing = false, onremove }: Props = $props();
</script>

<div class="relative mb-1.5 w-full max-w-[440px] rounded-r-control border-l-2 border-line-strong bg-surface-hover px-3 py-1.5 text-small" data-quoted-message aria-busy={loading || undefined}>
	<p class="truncate pr-5 text-fg-muted">
		{#if href}<a class="font-medium text-fg hover:underline" {href}>{author}</a>{:else}<span class="font-medium text-fg">{author}</span>{/if}{#if where}&nbsp;in {where}{/if}{#if when}&nbsp;· {when}{/if}
	</p>
	<p class="line-clamp-2 text-fg">{missing ? "This message is not available." : loading ? "…" : excerpt}</p>
	{#if onremove}
		<button type="button" class="absolute right-1 top-1 grid size-5 place-items-center rounded-control text-fg-muted hover:bg-surface-active hover:text-fg" aria-label="Stop quoting" title="Stop quoting" onclick={onremove}><Icon name="close" size={12} /></button>
	{/if}
</div>

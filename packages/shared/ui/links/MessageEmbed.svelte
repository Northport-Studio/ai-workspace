<script lang="ts">
	/*
	 * A message of another conversation referenced in a message, shown as a card under it: where and when it was said
	 * (`Message in #design · Tue`), who said it and what, and Go to. Stateless: the caller reads the message.
	 */
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** `#design`, `Mara Lind`. */
		where: string;
		/** `Tue`, `2h ago`. */
		when?: string;
		author: { id: string; name: string; image?: string | null };
		text: string;
		href: string;
		loading?: boolean;
		missing?: boolean;
	}

	let { where, when, author, text, href, loading = false, missing = false }: Props = $props();
</script>

<div class="flex w-full max-w-[440px] flex-col gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-3 py-2" data-reference-card="conversation-message" aria-busy={loading || undefined}>
	<div class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<Icon name="message-circle" size={14} class="shrink-0" />
		<span class="min-w-0 flex-1 truncate">Message in <span class="font-medium text-fg">{where}</span>{#if when}&nbsp;· {when}{/if}</span>
		<a class="shrink-0 rounded-(--r-2) border border-line px-2 py-0.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" {href}>Go to</a>
	</div>
	{#if missing}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">Not available</p>
	{:else if loading}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
	{:else}
		<div class="flex min-w-0 items-start gap-2">
			<Avatar name={author.name} seed={author.id} size={18} src={author.image ?? undefined} />
			<p class="line-clamp-3 min-w-0 flex-1 text-(length:--text-md)/(--lh) text-fg" title={author.name}>{text}</p>
		</div>
	{/if}
</div>

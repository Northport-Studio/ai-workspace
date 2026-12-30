<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** The page's title in its head row. */
		title?: string;
		/** Before the title: an icon, breadcrumbs. */
		lead?: Snippet;
		/** End of the head row: buttons (Ask goes last). */
		actions?: Snippet;
		/** Under the head and outside the scroll: tabs, a filter bar. */
		bar?: Snippet;
		children: Snippet;
		class?: string;
	}

	let { title, lead, actions, bar, children, class: klass = "" }: Props = $props();
</script>

<section class="p-main {klass}">
	{#if title || lead || actions}
		<header class="p-main-head">
			<div class="p-main-title">{@render lead?.()}{#if title}<h1 class="p-ell">{title}</h1>{/if}</div>
			{#if actions}<div class="p-main-actions">{@render actions()}</div>{/if}
		</header>
	{/if}
	{@render bar?.()}
	<div class="p-main-body">{@render children()}</div>
</section>

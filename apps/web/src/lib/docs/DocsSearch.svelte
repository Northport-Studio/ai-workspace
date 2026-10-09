<script lang="ts">
	/* The docs header's search field: "/" or a click opens the palette over the page. */
	import { CommandPalette, Icon } from "@yard/shared/ui";
	import { isTyping } from "#lib/hotkeys.svelte.ts";
	import { untrack } from "svelte";
	import type { DocSearchEntry } from "./docs.ts";
	import { DocsSearch } from "./search.svelte.ts";

	interface Props {
		index: DocSearchEntry[];
	}

	let { index }: Props = $props();
	// The index is built once with the site: read once.
	const search = new DocsSearch(untrack(() => index));

	function keydown(event: KeyboardEvent) {
		if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || search.open || isTyping(event.target)) return;
		event.preventDefault();
		search.show();
	}
</script>

<svelte:window onkeydown={keydown} />

<button
	type="button"
	class="flex h-10 w-full max-w-[320px] items-center gap-2 rounded-control border border-gray-9 bg-surface px-3 text-left text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover"
	aria-label="Search the docs"
	aria-keyshortcuts="/"
	data-docs-search
	onclick={() => search.show()}
>
	<Icon name="search" size={16} class="flex-none" />
	<span class="min-w-0 flex-1 truncate">Search the docs</span>
	<kbd class="flex-none rounded-control border border-line-strong px-1.5 text-small" aria-hidden="true">/</kbd>
</button>

{#if search.open}
	<CommandPalette
		query={search.query}
		sections={search.sections}
		selected={search.selected}
		placeholder="Search the docs"
		label="Search the docs"
		oninput={(query) => search.search(query)}
		onmove={(delta) => search.move(delta)}
		onpick={(i) => search.pick(i)}
		onclose={() => search.close()}
	/>
{/if}

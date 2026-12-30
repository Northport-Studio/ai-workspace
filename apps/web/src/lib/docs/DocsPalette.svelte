<script lang="ts">
	/* The docs' ⌘K palette on Pane's Palette: pages and headings, changelog entries, and Ask for someone signed in. */
	import { Palette } from "@yard/shared/ui";
	import type { DocsSearch } from "./search.svelte.ts";

	let { search }: { search: DocsSearch } = $props();
</script>

<Palette
	open={search.open}
	query={search.query}
	items={search.items}
	placeholder="Search the docs"
	label="Search the docs"
	onQuery={(query) => search.search(query)}
	onSelect={(item, opts) => search.pick(item, opts)}
	onClose={() => search.close()}
>
	{#snippet empty()}No page has “{search.query.trim()}”.{/snippet}
	{#snippet footer()}
		<span><kbd class="p-kbd">↑</kbd><kbd class="p-kbd">↓</kbd>move</span>
		<span><kbd class="p-kbd">↵</kbd>open</span>
		<span><kbd class="p-kbd">⌘</kbd><kbd class="p-kbd">↵</kbd>{search.signedIn ? "ask agent" : "new tab"}</span>
		<span><kbd class="p-kbd">Esc</kbd>close</span>
	{/snippet}
</Palette>

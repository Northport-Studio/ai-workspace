<script lang="ts">
	/* A JSON file of an example as a tree that folds (Pane's Tree); too big a file is cut, and that is said. */
	import { EmptyState, Tree } from "@yard/shared/ui";
	import { parseJsonTree } from "./json-tree.ts";

	interface Props {
		name: string;
		text: string;
		truncated?: boolean;
	}

	let { name, text, truncated = false }: Props = $props();

	const parsed = $derived(parseJsonTree(text));
	let opened = $state<Record<string, boolean>>({}); // ui-state: the folders the person opened or closed
	let selected = $state<string>(); // ui-state: the row the person picked
	const expanded = $derived.by(() => {
		if (!parsed.ok) return [];
		const start = new Set(parsed.tree.expanded);
		for (const [id, open] of Object.entries(opened)) open ? start.add(id) : start.delete(id);
		return [...start];
	});
</script>

<div class="jv" data-example-json>
	{#if !parsed.ok}
		<EmptyState size="sm" icon="file-json" title="{name} could not be read">{truncated ? "Only the head of the file was read, and it does not end as JSON." : parsed.error}</EmptyState>
	{:else}
		<Tree nodes={parsed.tree.nodes} {expanded} {selected} label={name} ontoggle={(id) => (opened = { ...opened, [id]: !expanded.includes(id) })} onselect={(id) => (selected = id)} class="p-mono" />
		{#if parsed.tree.more}<p class="p-c3 p-sm more">{parsed.tree.more.toLocaleString("en")} more values are not shown.</p>{/if}
	{/if}
</div>

<style>
	.jv {
		padding: var(--s2);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow: auto;
		max-height: 100%;
		min-height: 0;
	}
	.more {
		margin: var(--s2) var(--s2) 0;
	}
</style>

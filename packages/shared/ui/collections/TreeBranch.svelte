<script lang="ts">
	// Inside Tree: one level of sibling rows, each with its open children below it. No single root, so nothing is forwarded.
	import Icon from "../Icon.svelte";
	import type { TreeNode } from "./list-context.ts";
	import TreeBranch from "./TreeBranch.svelte";

	interface Props {
		nodes: TreeNode[];
		expanded: string[];
		selected?: string;
		/** Depth: 0 for the top rows. */
		level: number;
		ontoggle?: (id: string) => void;
		onselect?: (id: string) => void;
	}

	let { nodes, expanded, selected, level, ontoggle, onselect }: Props = $props();
</script>

{#each nodes as n (n.id)}
	{@const open = expanded.includes(n.id)}
	{@const folder = !!n.children?.length}
	<!-- svelte-ignore a11y_click_events_have_key_events (the Tree handles the keys) -->
	<div
		class={["p-row", { "is-selected": selected === n.id }]}
		role="treeitem"
		aria-selected={selected === n.id}
		aria-expanded={folder ? open : undefined}
		aria-level={level + 1}
		tabindex="-1"
		data-id={n.id}
		style:--lvl={level}
		onclick={() => onselect?.(n.id)}
	>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<span
			class="p-tw"
			onclick={(e) => {
				e.stopPropagation();
				ontoggle?.(n.id);
			}}><Icon name="chevron-right" class="p-i" /></span
		>
		<Icon name={n.icon ?? (folder ? "folder" : "file")} class={folder && !n.icon ? "p-i folder" : "p-i"} />
		<span class="p-row-title">{n.label}</span>
	</div>
	{#if folder}
		<div class="p-tree-group" role="group">
			{#if open}<TreeBranch nodes={n.children!} {expanded} {selected} level={level + 1} {ontoggle} {onselect} />{/if}
		</div>
	{/if}
{/each}

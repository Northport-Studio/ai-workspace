<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { type TreeNode, treeKey, visibleIds } from "./list-context.ts";
	import { stepIndex } from "./move.ts";
	import TreeBranch from "./TreeBranch.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "onselect" | "ontoggle" | "onkeydown" | "children"> {
		nodes: TreeNode[];
		/** The ids of the open folders. */
		expanded: string[];
		selected?: string;
		/** Draw the solid selection as if the tree had focus. */
		focused?: boolean;
		/** Rows with rounded corners (a sidebar's tree). */
		rounded?: boolean;
		/** The tree's accessible name. */
		label?: string;
		ontoggle?: (id: string) => void;
		onselect?: (id: string) => void;
	}

	let { nodes, expanded, selected, focused = false, rounded = false, label, ontoggle, onselect, class: cls, ...rest }: Props = $props();

	/*
	 * Up and Down move through the rows shown, Home and End to the first and last; Right opens a folder or steps into
	 * it, Left closes it or steps out to the parent; Enter and Space toggle a folder.
	 */
	function onkeydown(e: KeyboardEvent) {
		const lr = treeKey(nodes, expanded, selected, e.key);
		if (lr) {
			e.preventDefault();
			if ("toggle" in lr) ontoggle?.(lr.toggle);
			else onselect?.(lr.select);
			return;
		}
		if ((e.key === "Enter" || e.key === " ") && selected) {
			e.preventDefault();
			ontoggle?.(selected);
			return;
		}
		const shown = visibleIds(nodes, expanded);
		const next = stepIndex(e.key, selected ? shown.indexOf(selected) : -1, shown.length);
		if (next === null) return;
		e.preventDefault();
		onselect?.(shown[next]!);
	}
</script>

<div {...rest} class={["p-tree", { "is-focus": focused, rounded }, cls]} role="tree" aria-label={label} tabindex="0" {onkeydown}>
	<TreeBranch {nodes} {expanded} {selected} level={0} {ontoggle} {onselect} />
</div>

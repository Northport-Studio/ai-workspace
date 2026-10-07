<script lang="ts">
	import { TREE_COLORS, type BlockOf, type TreeNode } from "@yard/shared/canvas";
	import { TreeBlock, type TreeBlockNode } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"tree">;
		/** Levels to draw: zoomed out, only the top two. Unset: all. */
		depth?: number;
	}

	let { canvas, block, depth }: Props = $props();

	const label = (node: TreeNode): string | undefined => {
		const link = node.link;
		if (!link) return undefined;
		if ("path" in link) return link.path;
		if ("sheet" in link) return "the sheet";
		const target = canvas.byId.get(link.block);
		return target ? canvas.titleOf(target) : "a block that is gone";
	};
	const view = (nodes: TreeNode[]): TreeBlockNode[] =>
		nodes.map((node) => ({ id: node.id, title: node.title, color: node.color ? TREE_COLORS.indexOf(node.color) : undefined, collapsed: node.collapsed, linked: !!node.link, linkLabel: label(node), children: view(node.children) }));
	const nodes = $derived(view(block.nodes));
</script>

<!-- Folding a branch is stored on the block, so everyone sees the same outline. A node with a link opens it. -->
<TreeBlock title={block.title || "Tree"} {nodes} {depth} ontoggle={(id) => canvas.toggleTreeNode(block.id, id)} onopen={(id) => canvas.openTreeNode(block.id, id)} />

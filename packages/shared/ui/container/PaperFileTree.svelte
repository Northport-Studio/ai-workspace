<script lang="ts" module>
	export interface PaperFileNode {
		/** Unique key, e.g. "atlas/apps/web/src/assets/AssetGrid.tsx". */
		path: string;
		name: string;
		depth: number;
		dir: boolean;
		/** Directories only: expanded or collapsed. Leave undefined for a plain heading row. */
		open?: boolean;
		badge?: "A" | "M" | "D" | "C";
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import { rovingKeydown } from "./roving.ts";

	interface Props {
		nodes: PaperFileNode[];
		/** Path of the open file. */
		selected: string;
		onselect: (path: string) => void;
		/** Directory rows call this; without it they are static. */
		ontoggle?: (path: string) => void;
	}

	let { nodes, selected, onselect, ontoggle }: Props = $props();

	const BADGES = { A: "bg-paper-green", M: "bg-paper-amber", D: "bg-paper-red", C: "bg-red-solid" };
	const BADGE_LABELS = { A: "added", M: "modified", D: "deleted", C: "conflict: two versions wait for a decision" };

	/** The one row in the tab order: the selected file, or the first row. */
	const tabStop = $derived(nodes.some((n) => n.path === selected) ? selected : nodes[0]?.path);

	function activate(node: PaperFileNode) {
		if (node.dir) ontoggle?.(node.path);
		else onselect(node.path);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="box-content w-[210px] flex-none overflow-auto border-r border-paper-line p-[8px] font-mono text-[12px]" role="tree" aria-label="Files" tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=treeitem]")}>
	{#each nodes as node (node.path)}
		<button
			type="button"
			role="treeitem"
			aria-selected={!node.dir && node.path === selected}
			aria-expanded={node.dir ? (node.open ?? true) : undefined}
			aria-level={node.depth + 1}
			tabindex={node.path === tabStop ? 0 : -1}
			class={cx(
				"flex w-full items-center gap-[6px] rounded-[6px] border-none py-[5px] pr-[8px] text-left leading-[1.5]",
				!node.dir && node.path === selected ? "bg-paper-selected" : "bg-transparent hover:bg-paper-fill/60",
				node.dir ? "text-ink-5" : "text-ink",
				node.dir && !ontoggle && "cursor-default",
			)}
			style="padding-left:{8 + node.depth * 14}px"
			onclick={() => activate(node)}
		>
			{#if node.dir && node.open !== undefined}
				<Icon name={node.open ? "chevron-down" : "chevron-right"} size={10} class="flex-none" />
			{/if}
			<span class="min-w-0 flex-1 truncate">{node.name}</span>
			{#if node.badge}
				<span class={cx("flex-none rounded-[4px] px-[5px] py-[1px] font-mono text-[9px] font-semibold text-white", BADGES[node.badge])} title={BADGE_LABELS[node.badge]}>{node.badge}</span>
			{/if}
		</button>
	{/each}
</div>

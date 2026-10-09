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

	const BADGES = { A: "bg-ok-bg text-ok-text", M: "bg-warn-bg text-warn-text", D: "bg-danger-bg text-danger-text", C: "bg-danger-bg text-danger-text" };
	const BADGE_LABELS = { A: "Added", M: "Modified", D: "Deleted", C: "Conflict: two versions wait for a decision" };

	/** The one row in the tab order: the selected file, or the first row. */
	const tabStop = $derived(nodes.some((n) => n.path === selected) ? selected : nodes[0]?.path);

	function activate(node: PaperFileNode) {
		if (node.dir) ontoggle?.(node.path);
		else onselect(node.path);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="box-content w-[210px] flex-none overflow-auto border-r border-line p-2 font-mono text-small" role="tree" aria-label="Files" tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=treeitem]")}>
	{#each nodes as node (node.path)}
		<button
			type="button"
			role="treeitem"
			aria-selected={!node.dir && node.path === selected}
			aria-expanded={node.dir ? (node.open ?? true) : undefined}
			aria-level={node.depth + 1}
			tabindex={node.path === tabStop ? 0 : -1}
			class={cx(
				"flex min-h-8 w-full items-center gap-1.5 rounded-control border-none py-1 pr-2 text-left",
				!node.dir && node.path === selected ? "bg-accent-subtle" : "bg-transparent hover:bg-surface-hover",
				node.dir ? "text-fg-muted" : "text-fg",
				node.dir && !ontoggle && "cursor-default",
			)}
			style="padding-left:{8 + node.depth * 14}px"
			onclick={() => activate(node)}
		>
			{#if node.dir && node.open !== undefined}
				<Icon name={node.open ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
			{/if}
			<span class="min-w-0 flex-1 truncate">{node.name}</span>
			{#if node.badge}
				<span class={cx("flex-none rounded-control px-1.5 font-mono text-small font-semibold", BADGES[node.badge])} title={BADGE_LABELS[node.badge]} aria-label={BADGE_LABELS[node.badge]}>{node.badge}</span>
			{/if}
		</button>
	{/each}
</div>

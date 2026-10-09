<script lang="ts" module>
	/** A node as the block draws it. */
	export interface TreeBlockNode {
		id: string;
		title: string;
		/** Index into the branch colours; a top-level branch's colour carries down to its nodes. Unset: by its place. */
		color?: number;
		collapsed?: boolean;
		/** It opens something (a block, a file, a sheet); `linkLabel` says what, for the tooltip. */
		linked?: boolean;
		linkLabel?: string;
		children: TreeBlockNode[];
	}

	/** The branch colours, as static classes (the person colours of the design system). */
	const DOT = ["bg-avatar-1", "bg-avatar-2", "bg-avatar-3", "bg-avatar-4", "bg-avatar-5", "bg-avatar-6"];
	const BAR = ["border-avatar-1", "border-avatar-2", "border-avatar-3", "border-avatar-4", "border-avatar-5", "border-avatar-6"];
	const TEXT = ["text-fg", "text-fg", "text-fg", "text-fg", "text-fg", "text-fg"];
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		title: string;
		nodes: TreeBlockNode[];
		/** Levels drawn (1 is the top-level branches only): zoomed out, a tree shows its top two levels. Unset: all. */
		depth?: number;
		/** A branch was folded or unfolded. */
		ontoggle?: (id: string) => void;
		/** A node that links somewhere was clicked. */
		onopen?: (id: string) => void;
	}

	let { title, nodes, depth, ontoggle, onopen }: Props = $props();

	const count = (list: TreeBlockNode[]): number => list.reduce((n, node) => n + 1 + count(node.children), 0);
	const total = $derived(count(nodes));
</script>

{#snippet branch(list: TreeBlockNode[], level: number, color: number | null)}
	{#each list as node, i (node.id)}
		{@const hue = (node.color ?? color ?? i) % DOT.length}
		{@const open = !node.collapsed && (depth === undefined || level + 1 < depth)}
		<li class="flex flex-col" data-tree-node={node.id} data-depth={level} data-collapsed={node.collapsed ? "" : undefined}>
			<div class="flex min-w-0 items-center gap-[6px] rounded-control py-[2px] pr-[4px] hover:bg-surface-hover">
				{#if node.children.length && (depth === undefined || level + 1 < depth)}
					<button
						type="button"
						class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-active hover:text-fg"
						aria-label={node.collapsed ? `Unfold ${node.title}` : `Fold ${node.title}`}
						aria-expanded={!node.collapsed}
						data-nodrag
						data-tree-toggle={node.id}
						onclick={() => ontoggle?.(node.id)}
					>
						<Icon name={node.collapsed ? "chevron-right" : "chevron-down"} size={16} />
					</button>
				{:else}
					<span class="grid size-6 flex-none place-items-center" aria-hidden="true"><span class={cx("size-[6px] rounded-full", DOT[hue])}></span></span>
				{/if}
				{#if node.linked}
					<button
						type="button"
						class={cx("min-w-0 truncate border-none bg-transparent p-0 text-left text-small underline decoration-dotted underline-offset-[3px] hover:decoration-solid", level === 0 ? cx("font-semibold", TEXT[hue]) : "text-fg hover:text-fg")}
						title={node.linkLabel ? `Open ${node.linkLabel}` : undefined}
						data-nodrag
						data-tree-open={node.id}
						onclick={() => onopen?.(node.id)}>{node.title}</button
					>
					<Icon name="external" size={14} class="flex-none text-fg-muted" />
				{:else}
					<span class={cx("min-w-0 truncate text-small", level === 0 ? cx("font-semibold", TEXT[hue]) : "text-fg")}>{node.title}</span>
				{/if}
				{#if node.collapsed && node.children.length}<span class="flex-none text-small text-fg-muted">+{count(node.children)}</span>{/if}
			</div>
			{#if open && node.children.length}
				<ul class={cx("m-0 ml-[8px] flex list-none flex-col border-l pl-[10px]", BAR[hue])}>
					{@render branch(node.children, level + 1, hue)}
				</ul>
			{/if}
		</li>
	{/each}
{/snippet}

<!-- A hierarchy as a collapsible outline; each top-level branch keeps its colour down to its leaves. -->
<div class="flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface" data-tree-block>
	<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		<Tag>Tree</Tag>
		<span class="min-w-0 flex-1 truncate text-body font-semibold">{title}</span>
		<span class="flex-none text-small text-fg-muted">{total} {total === 1 ? "node" : "nodes"}</span>
	</div>
	<!-- Focusable so the keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div role="region" aria-label="Nodes of {title}" tabindex="0" data-scroll class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[8px] py-[6px]">
		{#if nodes.length}
			<ul class="m-0 flex list-none flex-col p-0">{@render branch(nodes, 0, null)}</ul>
		{:else}
			<span class="px-1 text-small text-fg-muted">No nodes yet</span>
		{/if}
	</div>
</div>

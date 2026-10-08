<script lang="ts" module>
	export interface RepoTreeNode {
		path: string;
		name: string;
		/** Nesting level, 0 at the root. */
		depth: number;
		dir: boolean;
		/** Directories only: children are shown. */
		open?: boolean;
		/** Has a `dir`/`file` highlight (filled star). */
		highlighted: boolean;
		/** The file open in the code pane. */
		selected?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Visible rows in display order (children of closed directories left out). */
		nodes: RepoTreeNode[];
		ontoggle: (path: string) => void;
		onopen: (path: string) => void;
		onstar: (path: string) => void;
		onextract: (path: string) => void;
		/** View-only: stars show what is highlighted but cannot be changed, and there is no Extract. */
		readonly?: boolean;
	}

	let { nodes, ontoggle, onopen, onstar, onextract, readonly = false }: Props = $props();
</script>

<div class="flex flex-col font-mono text-small">
	{#each nodes as node (node.path)}
		<div
			class={cx("flex items-center gap-[6px] rounded-control py-[4px] pr-[6px]", node.selected && "bg-accent-subtle", node.dir ? "text-fg-muted" : "text-fg")}
			style="padding-left:{6 + node.depth * 14}px"
			data-path={node.path}
			data-dir={node.dir ? "true" : undefined}
		>
			{#if readonly}
				<span class={cx("flex-none px-[2px] font-sans text-small", node.highlighted ? "text-warn-text" : "text-fg-muted")} title={node.highlighted ? "Highlighted" : undefined}>{node.highlighted ? "★" : "☆"}</span>
			{:else}
				<button
					type="button"
					title="Highlight"
					aria-label={node.highlighted ? `Remove highlight from ${node.name}` : `Highlight ${node.name}`}
					aria-pressed={node.highlighted}
					class={cx("flex-none border-none bg-transparent px-[2px] py-0 font-sans text-small", node.highlighted ? "text-warn-text" : "text-fg-muted hover:text-fg-muted")}
					onclick={() => onstar(node.path)}
				>
					{node.highlighted ? "★" : "☆"}
				</button>
			{/if}
			{#if node.dir}
				<button
					type="button"
					aria-expanded={!!node.open}
					class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-inherit hover:text-fg"
					onclick={() => ontoggle(node.path)}
				>
					{node.open ? "▾" : "▸"}
					{node.name}
				</button>
			{:else}
				<button
					type="button"
					aria-current={node.selected ? "true" : undefined}
					class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-inherit"
					onclick={() => onopen(node.path)}
				>
					{node.name}
				</button>
				{#if !readonly}
					<button
						type="button"
						title="Extract as block"
						class="flex-none rounded-control border border-line-strong bg-transparent px-[6px] py-[1px] font-sans text-small text-fg hover:bg-surface-active"
						onclick={() => onextract(node.path)}
					>
						Extract
					</button>
				{/if}
			{/if}
		</div>
	{/each}
</div>

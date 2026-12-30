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
	import Icon from "../Icon.svelte";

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

<div class="flex flex-col font-mono text-(length:--text-sm)/(--lh)">
	{#each nodes as node (node.path)}
		<div
			class={cx("flex min-h-7 items-center gap-1.5 rounded-(--r-2) py-0.5 pr-1.5", node.selected && "bg-(--accent-soft)", node.dir ? "text-(--text-2)" : "text-fg")}
			style="padding-left:{6 + node.depth * 14}px"
			data-path={node.path}
			data-dir={node.dir ? "true" : undefined}
		>
			{#if readonly}
				<span class={cx("flex-none px-0.5 font-sans text-(length:--text-sm)/(--lh)", node.highlighted ? "text-warn-text" : "text-(--text-2)")} title={node.highlighted ? "Highlighted" : undefined}>{node.highlighted ? "★" : "☆"}</span>
			{:else}
				<button
					type="button"
					title="Highlight"
					aria-label={node.highlighted ? `Remove highlight from ${node.name}` : `Highlight ${node.name}`}
					aria-pressed={node.highlighted}
					class={cx("grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent p-0 font-sans text-(length:--text-sm)/(--lh) hover:bg-(--hover)", node.highlighted ? "text-warn-text" : "text-(--text-2) hover:text-fg")}
					onclick={() => onstar(node.path)}
				>
					{node.highlighted ? "★" : "☆"}
				</button>
			{/if}
			{#if node.dir}
				<button
					type="button"
					aria-expanded={!!node.open}
					class="flex min-h-6 min-w-0 flex-1 items-center gap-1 border-none bg-transparent p-0 text-left text-inherit hover:text-fg"
					onclick={() => ontoggle(node.path)}
				>
					<Icon name={node.open ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
					<span class="min-w-0 truncate">{node.name}</span>
				</button>
			{:else}
				<button
					type="button"
					aria-current={node.selected ? "true" : undefined}
					class="min-h-6 min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-inherit"
					onclick={() => onopen(node.path)}
				>
					{node.name}
				</button>
				{#if !readonly}
					<button
						type="button"
						title="Extract as block"
						class="h-6 flex-none rounded-(--r-2) border border-line-strong bg-(--panel) px-2 font-sans text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover)"
						onclick={() => onextract(node.path)}
					>
						Extract
					</button>
				{/if}
			{/if}
		</div>
	{/each}
</div>

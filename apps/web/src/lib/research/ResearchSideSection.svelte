<script lang="ts" module>
	export interface ResearchSideCategory {
		path: string;
		name: string;
		count: number;
		href: string;
		/** Open: its sub-categories and docs show under it. */
		open: boolean;
		children: ResearchSideCategory[];
		docs: { key: string; title: string; href: string }[];
	}

	/** The Research part of the Docs column. */
	export interface ResearchSide {
		total: number;
		/** The research page. */
		href: string;
		categories: ResearchSideCategory[];
		/** What is open now (`library`, `cat:<path>`, `doc:<docId>`). */
		active: string | null;
	}
</script>

<script lang="ts">
	/*
	 * The Research row of the Docs column: the page and how much there is, which unfolds to its topics, a folding tree
	 * whose open topic lists its docs. Stateless: links and counts in.
	 */
	import { Icon, IconButton, SidebarItem } from "@yard/shared/ui";

	interface Props {
		side: ResearchSide;
		/** Folded, it is one row: Research and how much there is. */
		open?: boolean;
		ontoggle?: () => void;
	}

	let { side, open = true, ontoggle }: Props = $props();
</script>

{#snippet tree(nodes: ResearchSideCategory[], depth: number)}
	{#each nodes as node (node.path)}
		<div class="node" style:--depth={depth}>
			<SidebarItem label={node.name} icon={node.open ? "folder-open" : "folder"} href={node.href} count={node.count} active={side.active === `cat:${node.path}`} />
		</div>
		{#if node.open}
			{@render tree(node.children, depth + 1)}
			{#each node.docs as doc (doc.key)}
				<div class="node" style:--depth={depth + 1}>
					<SidebarItem label={doc.title} icon="book-open" href={doc.href} active={side.active === `doc:${doc.key}`} />
				</div>
			{/each}
		{/if}
	{/each}
{/snippet}

<div class="research-side" data-research-side>
	<div class="head p-nav">
		{#if ontoggle && side.categories.length}
			<IconButton label={open ? "Fold Research" : "Unfold Research"} variant="bare" size={20} expanded={open} onclick={ontoggle} data-research-side-fold><Icon name="chevron-right" class={open ? "p-i sm turned" : "p-i sm"} /></IconButton>
		{/if}
		<SidebarItem label="Research" icon="library" count={side.total || undefined} href={side.href} active={side.active === "library"} />
	</div>
	{#if open}{@render tree(side.categories, 1)}{/if}
</div>

<style>
	.research-side {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.head {
		position: relative;
		flex-direction: row;
		align-items: center;
	}
	.head :global(.p-nav-item) {
		flex: 1;
		min-width: 0;
	}
	.head :global(.turned) {
		transform: rotate(90deg);
	}
	.node {
		padding-left: calc(var(--depth, 0) * 14px);
	}
</style>

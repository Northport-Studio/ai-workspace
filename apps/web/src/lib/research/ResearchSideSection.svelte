<script lang="ts" module>
	import type { IconName } from "@yard/shared/ui/icons.ts";

	export interface ResearchSideItem {
		key: string;
		label: string;
		icon?: IconName;
		count?: number;
		href: string;
		/** Indented under the item before it. */
		sub?: boolean;
		/** A project's colour (By project tag). */
		hue?: number;
	}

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
		/** "Research" with the count and +, then the library, its layers; or the org's head. */
		label: string;
		total: number;
		groups: { label?: string; items: ResearchSideItem[] }[];
		categories: ResearchSideCategory[];
		/** The key of the item open now (`library`, `layer:topic`, `via:own`, `cat:<path>`, `doc:<docId>`). */
		active: string | null;
		onrequest?: () => void;
	}
</script>

<script lang="ts">
	/*
	 * The Research row of the Docs column (wave 17, design.md Web): the library with its count and +, which unfolds to
	 * its three layers, Sharing (Made in, Shared with, the org's research), and By category, a folding tree whose open
	 * category lists its docs. In the `all` scope the org's: Made in the org, Shared by projects, Needs a refresh,
	 * Layers, By project tag. What holds nothing is left out. Stateless: links and counts in.
	 */
	import { Icon, IconButton, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import type { Hue } from "@yard/shared/ui/objects/types.ts";

	interface Props {
		side: ResearchSide;
		/** Folded, it is one row: Research and how much there is. */
		open?: boolean;
		ontoggle?: () => void;
	}

	let { side, open = true, ontoggle }: Props = $props();

	const library = $derived(side.groups[0]?.items[0]);
	/** What holds something (or is where the person is): a row that says 0 tells nothing. */
	const worth = (items: ResearchSideItem[]) => items.filter((i) => i.count === undefined || i.count > 0 || side.active === i.key);
	const first = $derived(worth(side.groups[0]?.items.slice(1) ?? []));
	const rest = $derived(side.groups.slice(1).map((g) => ({ ...g, items: worth(g.items) })).filter((g) => g.items.length));
	const holds = $derived(first.length + rest.length + side.categories.length > 0);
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
		{#if ontoggle && holds}
			<IconButton label={open ? "Fold Research" : "Unfold Research"} variant="bare" size={20} expanded={open} onclick={ontoggle} data-research-side-fold><Icon name="chevron-right" class={open ? "p-i sm turned" : "p-i sm"} /></IconButton>
		{/if}
		<SidebarItem label="Research" icon="library" count={side.total || undefined} href={library?.href} active={side.active === "library"} title={side.label} />
		{#if side.onrequest}<IconButton label="Research a topic" variant="bare" size={20} onclick={side.onrequest} data-research-side-new><Icon name="plus" class="p-i sm" /></IconButton>{/if}
	</div>
	{#if open}
	{#if first.length}
	<SidebarGroup aria-label={side.label}>
		{#each first as item (item.key)}
			<div class="node" style:--depth={1}>
				<SidebarItem label={item.label} icon={item.icon} count={item.count} href={item.href} active={side.active === item.key} />
			</div>
		{/each}
	</SidebarGroup>
	{/if}
	{#each rest as group, i (group.label ?? i)}
		<SidebarGroup label={group.label}>
			{#each group.items as item (item.key)}
				<div class="node" style:--depth={item.sub ? 1 : 0}>
					{#if item.hue}
						<SidebarItem label={item.label} dot={item.hue as Hue} count={item.count} href={item.href} active={side.active === item.key} />
					{:else}
						<SidebarItem label={item.label} icon={item.icon} count={item.count} href={item.href} active={side.active === item.key} />
					{/if}
				</div>
			{/each}
		</SidebarGroup>
	{/each}
	{#if side.categories.length}
		<SidebarGroup label="By category">
			{@render tree(side.categories, 0)}
		</SidebarGroup>
	{/if}
	{/if}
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

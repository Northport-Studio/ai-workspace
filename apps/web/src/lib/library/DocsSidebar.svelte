<script lang="ts" module>
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import type { DocRow } from "./docs.svelte.ts";

	/** One project's docs in the column: the scope's own, or each project's of the `all` scope. */
	export interface DocsSideGroup {
		key: string;
		/** "Docs", or a project's name in the `all` scope. */
		label: string;
		/** A project's colour (`all` scope). */
		hue?: number | null;
		/** In the `all` scope a project folds; the scope's own docs are always there. */
		open?: boolean;
		folders: { path: string; open: boolean; docs: DocRow[] }[];
		docs: DocRow[];
	}

	export interface DocsSidePlace {
		key: string;
		label: string;
		icon: IconName;
		href: string;
		count?: number;
		active: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The Docs app's navigation, in the shell's sidebar (`pageChrome` side): the places, the docs by folder (by project
	 * in the `all` scope), Research as one row that unfolds, and Trash. On a phone it is drawn above the list. Stateless:
	 * rows in, picks out; what is folded is kept by `DocsView`.
	 */
	import { ContextMenu, type ContextMenuItem, Icon, IconButton, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import InlineRename from "#lib/files/InlineRename.svelte";
	import ResearchSideSection, { type ResearchSide } from "#lib/research/ResearchSideSection.svelte";

	interface Props {
		places: DocsSidePlace[];
		groups: DocsSideGroup[];
		loaded?: boolean;
		/** The doc open now. */
		active?: string | null;
		href: (doc: DocRow) => string;
		/** A folder (`<group>/<path>`), a project (its group's key) or `research` was folded or unfolded. */
		onfold: (key: string, open: boolean) => void;
		/** Off in the `all` scope (pick a project to make one in). */
		onnew?: () => void;
		trashHref?: string | null;
		/** The research library, its layers, sharing and categories. Off with the feature. */
		research?: ResearchSide | null;
		researchOpen?: boolean;
		menu?: (doc: DocRow) => ContextMenuItem[];
		onmenu?: (id: string, doc: DocRow) => void;
		/** The row id being renamed here. */
		renaming?: string | null;
		onrename?: (doc: DocRow, title: string) => void;
		oncancelrename?: () => void;
		/** Drawn in the shell's sidebar, which scrolls it. */
		inShell?: boolean;
	}

	let { places, groups, loaded = true, active = null, href, onfold, onnew, trashHref = null, research = null, researchOpen = false, menu, onmenu, renaming = null, onrename, oncancelrename, inShell = false }: Props = $props();
</script>

{#snippet docs(rows: DocRow[], depth: number)}
	{#each rows as doc (doc.id)}
		<div class="node" style:--depth={depth}>
			{#if renaming === doc.id}
				<div class="p-nav-item"><Icon name="file-text" class="p-i" /><InlineRename name={doc.title} dir onsubmit={(title) => onrename?.(doc, title)} oncancel={() => oncancelrename?.()} /></div>
			{:else if menu && onmenu}
				<ContextMenu items={menu(doc)} label="{doc.title} actions" onselect={(id) => onmenu(id, doc)}>
					{@render item(doc)}
				</ContextMenu>
			{:else}
				{@render item(doc)}
			{/if}
		</div>
	{/each}
{/snippet}

{#snippet item(doc: DocRow)}
	<SidebarItem label={doc.title} icon={doc.author?.kind === "agent" || doc.madeBy ? "bot" : "file-text"} href={href(doc)} active={!!active && (doc.docId === active || doc.slug === active)} title={doc.title} />
{/snippet}

{#snippet fold(key: string, label: string, open: boolean, count: number, depth: number, hue?: number | null)}
	<div class="node" style:--depth={depth}>
		<button type="button" class="p-nav-item fold" aria-expanded={open} onclick={() => onfold(key, !open)} data-docs-fold={key}>
			<Icon name="chevron-right" size={14} class={open ? "turn open" : "turn"} />
			{#if hue}<span class="p-pdot p-hue{hue}" aria-hidden="true"></span>{:else if hue === undefined}<Icon name={open ? "folder-open" : "folder"} class="p-i" />{:else}<Icon name="box" class="p-i" />{/if}
			<span class="p-nav-label">{label}</span><span class="p-nav-count">{count}</span>
		</button>
	</div>
{/snippet}

{#snippet tree(group: DocsSideGroup, depth: number)}
	{#each group.folders as folder (folder.path)}
		{@render fold(`${group.key}/${folder.path}`, folder.path, folder.open, folder.docs.length, depth)}
		{#if folder.open}{@render docs(folder.docs, depth + 1)}{/if}
	{/each}
	{@render docs(group.docs, depth)}
{/snippet}

<nav class={["docs-side", inShell && "in-shell"]} aria-label="Docs" data-docs-sidebar>
	<SidebarGroup>
		{#each places as place (place.key)}
			<SidebarItem label={place.label} icon={place.icon} href={place.href} active={place.active} count={place.count || undefined} />
		{/each}
	</SidebarGroup>
	{#if research}<ResearchSideSection side={research} open={researchOpen} ontoggle={() => onfold("research", !researchOpen)} />{/if}
	{#each groups.filter((g) => g.open === undefined) as group (group.key)}
		<SidebarGroup label={group.label}>
			{#snippet action()}
				{#if onnew}<IconButton label="New doc" shortcut="C" variant="bare" size={20} onclick={onnew} data-docs-new><Icon name="plus" class="p-i sm" /></IconButton>{/if}
			{/snippet}
			{@render tree(group, 0)}
			{#if !group.docs.length && !group.folders.length}<p class="none p-sm p-c3">{loaded ? "No docs yet" : ""}</p>{/if}
		</SidebarGroup>
	{/each}
	{#if groups.some((g) => g.open !== undefined)}
		<SidebarGroup label="By project">
			{#each groups.filter((g) => g.open !== undefined) as group (group.key)}
				{@render fold(group.key, group.label, !!group.open, group.docs.length + group.folders.reduce((n, f) => n + f.docs.length, 0), 0, group.hue ?? null)}
				{#if group.open}{@render tree(group, 1)}{/if}
			{/each}
		</SidebarGroup>
	{/if}
	{#if trashHref}<div class="foot"><SidebarItem label="Trash" icon="trash-2" href={trashHref} /></div>{/if}
</nav>

<style>
	.docs-side {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-height: 0;
	}
	.docs-side:not(.in-shell) {
		padding: 8px 6px;
		background: var(--panel);
	}
	.node {
		padding-left: calc(var(--depth, 0) * 14px);
	}
	.fold {
		width: 100%;
		text-align: start;
	}
	.fold :global(.turn) {
		flex: none;
		margin: 0 -4px 0 -2px;
		color: var(--text-3);
	}
	.fold :global(.turn.open) {
		transform: rotate(90deg);
	}
	.none {
		margin: 0;
		min-height: 28px;
		padding: 4px 10px;
	}
</style>

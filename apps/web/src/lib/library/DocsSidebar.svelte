<script lang="ts" module>
	export interface DocsSideDoc {
		docId: string;
		title: string;
		href: string;
		folder: string;
		/** An agent drafted it. */
		agent?: boolean;
	}

	export interface DocsSideGroup {
		/** "Docs in Shed", or a project's name in the `all` scope. */
		label: string;
		docs: DocsSideDoc[];
	}
</script>

<script lang="ts">
	/*
	 * The Docs app's column (plan §2.2): New doc (C), search, Recent, Starred, Open comments, Drafted by agents, then
	 * the docs of the project by folder ("Docs in Shed"; each project in the `all` scope), "+ New doc", and Templates
	 * and Trash at the foot. Stateless: links and counts in, the search and New doc out.
	 */
	import { Icon, IconButton, SearchField, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import ResearchSideSection, { type ResearchSide } from "#lib/research/ResearchSideSection.svelte";
	import type { DocsPlace } from "./docs.svelte.ts";

	interface Props {
		place: DocsPlace | null;
		placeHref: (place: DocsPlace) => string;
		counts: Partial<Record<DocsPlace, number>>;
		groups: DocsSideGroup[];
		/** The doc open now. */
		active?: string | null;
		query: string;
		onquery: (value: string) => void;
		searchLabel: string;
		/** Off in the `all` scope (pick a project to make one in). */
		onnew?: () => void;
		trashHref?: string | null;
		/** The Research section (wave 17): the library, its layers, sharing and categories. Off with the feature. */
		research?: ResearchSide | null;
	}

	let { place, placeHref, counts, groups, active = null, query, onquery, searchLabel, onnew, trashHref = null, research = null }: Props = $props();
</script>

<nav class="docs-side" aria-label="Docs" data-docs-sidebar>
	<div class="top">
		<span class="p-sm p-c2 name">Docs</span>
		{#if onnew}
			<IconButton label="New doc" shortcut="C" variant="bare" size={24} onclick={onnew} data-docs-new><Icon name="square-pen" class="p-i" /></IconButton>
		{/if}
	</div>
	<SearchField value={query} onchange={onquery} placeholder={searchLabel} />
	<SidebarGroup>
		<SidebarItem label="All docs" icon="file-text" href={placeHref("all")} active={place === "all" && !active} count={counts.all} />
		<SidebarItem label="Recent" icon="clock" href={placeHref("recent")} active={place === "recent"} />
		<SidebarItem label="Starred" icon="star" />
		<SidebarItem label="Open comments" icon="message-square" />
		<SidebarItem label="Drafted by agents" icon="bot" href={placeHref("agents")} active={place === "agents"} count={counts.agents || undefined} />
	</SidebarGroup>
	{#each groups as group (group.label)}
		<SidebarGroup label={group.label}>
			{#snippet action()}
				{#if onnew}<IconButton label="New doc" variant="bare" size={20} onclick={onnew}><Icon name="plus" class="p-i sm" /></IconButton>{/if}
			{/snippet}
			{#each group.docs as doc (doc.href)}
				<SidebarItem label={doc.title} icon={doc.agent ? "bot" : "file-text"} href={doc.href} active={doc.docId === active} sub={!!doc.folder} />
			{:else}
				<p class="none p-sm p-c3">No docs yet</p>
			{/each}
			{#if onnew}<SidebarItem label="New doc" icon="plus" onpress={onnew} />{/if}
		</SidebarGroup>
	{/each}
	{#if research}<ResearchSideSection side={research} />{/if}
	<div class="foot">
		<SidebarItem label="Templates" icon="layout-template" />
		{#if trashHref}<SidebarItem label="Trash" icon="trash-2" href={trashHref} />{/if}
	</div>
</nav>

<style>
	.docs-side {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 6px;
		min-height: 0;
		overflow: auto;
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 6px;
	}
	.name {
		font-weight: 600;
	}
	.none {
		margin: 0;
		padding: 2px 10px;
	}
	.foot {
		margin-top: auto;
		padding-top: 8px;
		border-top: 1px solid var(--line);
	}
</style>

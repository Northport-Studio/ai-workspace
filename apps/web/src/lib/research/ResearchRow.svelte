<script lang="ts" module>
	import type { ResearchProjectTag } from "@yard/shared/contract";
	import type { Freshness, Relevance, ResearchRow, ScopeChip as Chip, VersionState } from "./research.ts";

	/** One row as the list draws it: the row and what the page worked out for it. */
	export interface ResearchRowView {
		row: ResearchRow;
		href: string;
		chip: Chip;
		fresh: Freshness;
		relevance: Relevance;
		/** The org view: the projects that use it, and its version state. */
		usedBy?: (ResearchProjectTag & { hue: number })[];
		version?: VersionState;
		/** "From Lantern" in Shared this week. */
		from?: string;
	}
</script>

<script lang="ts">
	/*
	 * One research doc in a library list: its title, scope chip and category, depth, sources, when it was checked and
	 * how relevant it is (a project's library); or depth, checked, the projects using it and its version state (the
	 * org's). Stateless.
	 */
	import { Icon } from "@yard/shared/ui";
	import CategoryChip from "./CategoryChip.svelte";
	import DepthBadge from "./DepthBadge.svelte";
	import FreshDot from "./FreshDot.svelte";
	import LevelMeter from "./LevelMeter.svelte";
	import ScopeChip from "./ScopeChip.svelte";

	let { view, columns = "library" }: { view: ResearchRowView; columns?: "library" | "org" } = $props();
	const r = $derived(view.row);
</script>

<a class="rrow {columns}" href={view.href} data-research-row={r.id}>
	<Icon name="book-open" class="p-i doc-i" />
	<span class="main">
		<span class="title">{r.title}</span>
		<span class="meta">
			<ScopeChip chip={view.chip} />
			<CategoryChip category={r.category} />
			{#if columns === "library"}
				{#if r.uses > 0}<span class="p-sm p-c3 note"><Icon name="bot" size={13} />Used {r.uses === 1 ? "once" : `${r.uses} times`}</span>
				{:else if r.examples > 0}<span class="p-sm p-c3 note"><Icon name="layout-grid" size={13} />{r.examples} {r.examples === 1 ? "example" : "examples"}</span>{/if}
			{/if}
		</span>
	</span>
	<span class="c depth"><DepthBadge layer={r.layer} /></span>
	{#if columns === "library"}
		<span class="c src p-sm p-c2">{#if typeof r.sourceCount === "number"}<Icon name="link" size={13} />{r.sourceCount} {r.sourceCount === 1 ? "source" : "sources"}{/if}</span>
		<span class="c"><FreshDot fresh={view.fresh} /></span>
		<span class="c"><LevelMeter level={view.relevance.level} label={view.relevance.label} /></span>
	{:else}
		<span class="c"><FreshDot fresh={view.fresh} /></span>
		<span class="c used">
			{#each view.usedBy ?? [] as p (p.id)}<span class="p-chip key"><span class="p-dot-c p-hue{p.hue}"></span><span class="p-chip-id">{p.key ?? p.name}</span></span>{/each}
		</span>
		<span class="c ver {view.from ? 'accent' : (view.version?.tone ?? 'neutral')}">
			{#if view.from}<Icon name="arrow-up" size={13} />{view.from}
			{:else if view.version}<Icon name={view.version.icon} size={13} />{view.version.label}{/if}
		</span>
	{/if}
</a>

<style>
	.rrow {
		display: grid;
		align-items: center;
		gap: var(--s3);
		min-height: 48px;
		padding: 6px var(--s2);
		border-bottom: 1px solid var(--line);
		color: var(--text);
		text-decoration: none;
	}
	.rrow.library {
		grid-template-columns: 22px minmax(0, 1fr) 96px 92px 120px 112px;
	}
	.rrow.org {
		grid-template-columns: 22px minmax(0, 1fr) 120px 112px 150px 160px;
	}
	.rrow:hover {
		background: var(--hover);
		text-decoration: none;
	}
	.rrow :global(.doc-i) {
		color: var(--accent);
		width: 16px;
		height: 16px;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}
	.title {
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		overflow: hidden;
	}
	.note {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.c {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		white-space: nowrap;
	}
	.used {
		gap: 4px;
	}
	.key {
		height: 18px;
		gap: 4px;
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.ver {
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.ver.accent {
		color: var(--accent-text);
	}
	.ver.ok {
		color: var(--text-2);
	}
</style>

<script lang="ts" module>
	import type { ResearchLayer } from "@yard/shared/contract";
	import type { ResearchRowView } from "./ResearchRow.svelte";

	export interface LibraryGroup {
		/** A layer (By layer) or a top category (By category). */
		key: string;
		layer?: ResearchLayer;
		label: string;
		note?: string;
		rows: ResearchRowView[];
	}

	export interface LibraryFilterChip {
		label: string;
		count: number;
		href: string;
		on: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A project's research library (wave 17): the head line (docs, categories, sources, made here, shared with it, in
	 * need of a refresh), the scope switch, the category filters, then the docs by layer (Foundations, Topics, Deep
	 * dives; the first few of each with "6 more foundations") or by category. Stateless: the page works out the rows.
	 */
	import { EmptyState, Icon, Segmented } from "@yard/shared/ui";
	import ResearchRow from "./ResearchRow.svelte";
	import { LAYER_ICON, LAYER_NOUN } from "./research.ts";

	interface Props {
		title: string;
		/** "38 docs", "8 categories", … with the number first. */
		stats: { n: number; label: string }[];
		filters: LibraryFilterChip[];
		modes: { value: string; label: string }[];
		mode: string;
		onmode: (mode: string) => void;
		groups: LibraryGroup[];
		loaded: boolean;
		error?: string | null;
		/** Rows shown of each group before "N more". */
		fold?: number;
		/** Filters are on and nothing matches (not an empty library). */
		filtered?: boolean;
		onrequest?: () => void;
	}

	let { title, stats, filters, modes, mode, onmode, groups, loaded, error = null, fold = 3, filtered = false, onrequest }: Props = $props();

	let opened = $state<ReadonlySet<string>>(new Set()); // ui-state: the groups shown whole ("6 more foundations")
	const empty = $derived(loaded && !error && groups.length === 0);

	function more(g: LibraryGroup): string {
		const n = g.rows.length - fold;
		if (g.layer) return `${n} more ${LAYER_NOUN[g.layer][n === 1 ? 0 : 1]}`;
		return `${n} more in ${g.label}`;
	}
</script>

<div class="lib" data-research-library>
	<div class="head">
		<h1 class="name">{title}</h1>
		<div class="stats p-sm p-c2">
			{#each stats as s (s.label)}<span><b>{s.n}</b> {s.label}</span>{/each}
		</div>
	</div>
	<div class="bar">
		<div class="filters" role="group" aria-label="Categories">
			{#each filters as f (f.label)}
				<a class="p-filter" class:on={f.on} href={f.href} aria-current={f.on ? "true" : undefined} data-research-filter={f.label}>{f.label}<span class="p-c3">{f.count}</span></a>
			{/each}
		</div>
		<Segmented size="sm" role="radio" label="Which research" items={modes} value={mode} onchange={onmode} data-research-scope />
	</div>

	{#if error}
		<div class="p-empty"><div class="p-empty-title">Research could not be read</div><div class="p-empty-text">{error}</div></div>
	{:else if !loaded}
		<div class="p-empty"><div class="p-empty-text">Reading the library…</div></div>
	{:else if empty}
		{#if filtered}
			<EmptyState title="No research here" icon="search">Nothing in this view matches. Pick All or another category.</EmptyState>
		{:else}
			<div class="first" data-research-empty>
				<EmptyState title="No research yet" size="page" icon="library">
					Research is what agents and people read before they decide: a foundation on an area, a topic comparing techniques, a deep dive with measurements. Ask an agent to research a first topic; it files the doc here with its sources.
					{#snippet action()}
						{#if onrequest}<button type="button" class="p-btn primary" onclick={onrequest} data-research-request><Icon name="telescope" class="p-i" />Research a first topic</button>{/if}
					{/snippet}
				</EmptyState>
			</div>
		{/if}
	{:else}
		<div class="cols p-sm p-c3" aria-hidden="true">
			<span></span><span>Doc</span><span>Depth</span><span>Sources</span><span>Checked</span><span>Relevance</span>
		</div>
		{#each groups as g (g.key)}
			{@const whole = opened.has(g.key) || g.rows.length <= fold + 1}
			<section class="group" data-research-group={g.key}>
				<div class="ghead">
					{#if g.layer}<Icon name={LAYER_ICON[g.layer]} size={16} />{:else}<span class="p-dot-c"></span>{/if}
					<h2>{g.label}</h2>
					{#if g.note}<span class="p-sm p-c2 note">{g.note}</span>{/if}
					<span class="p-sm p-c3 count">{g.rows.length} {g.rows.length === 1 ? "doc" : "docs"}</span>
				</div>
				{#each whole ? g.rows : g.rows.slice(0, fold) as view (view.row.id)}
					<ResearchRow {view} />
				{/each}
				{#if !whole}
					<button type="button" class="more p-sm" onclick={() => (opened = new Set([...opened, g.key]))} data-research-more={g.key}><Icon name="chevron-down" size={14} />{more(g)}</button>
				{/if}
			</section>
		{/each}
	{/if}
</div>

<style>
	.lib {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4) var(--s5) var(--s6);
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: var(--s4);
		flex-wrap: wrap;
	}
	.name {
		margin: 0;
		font-size: var(--text-xl);
		font-weight: 600;
	}
	.stats {
		display: flex;
		gap: var(--s3);
		flex-wrap: wrap;
	}
	.stats b {
		font-weight: 600;
		color: var(--text);
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		flex-wrap: wrap-reverse;
	}
	.filters {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.filters > .p-filter {
		color: var(--text);
		text-decoration: none;
	}
	.filters > .p-filter.on {
		background: var(--accent-soft);
		color: var(--accent-text);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.cols {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) 96px 92px 120px 112px;
		gap: var(--s3);
		padding: 0 var(--s2);
	}
	.group {
		display: flex;
		flex-direction: column;
	}
	.ghead {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
		padding: var(--s3) 0 var(--s2);
		border-bottom: 1px solid var(--line);
	}
	.ghead > :global(.p-i) {
		align-self: center;
	}
	.ghead h2 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.ghead .note {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.ghead .count {
		margin-left: auto;
		white-space: nowrap;
	}
	.more {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
		padding: 8px var(--s2);
		border: 0;
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.more:hover {
		color: var(--accent-text);
	}
	.first {
		padding: var(--s6) 0;
	}
</style>

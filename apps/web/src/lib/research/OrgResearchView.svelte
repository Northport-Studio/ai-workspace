<script lang="ts" module>
	export interface OrgProjectCard {
		id: string;
		name: string;
		key: string | null;
		hue: number;
		uses: number;
		made: number;
		shared: number;
		/** Of the org's research, how much it uses (0–1). */
		share: number;
		href: string;
	}
</script>

<script lang="ts">
	/*
	 * The org's research (`/[org]/all/docs/research`, wave 17): the head line, a card per project (uses, made, shares),
	 * the category filters, Shared this week (what projects shared or moved to org level, with where from), then all
	 * research with the projects that use each doc and its version state. Stateless.
	 */
	import { Button, EmptyState, Icon } from "@yard/shared/ui";
	import ResearchRow, { type ResearchRowView } from "./ResearchRow.svelte";
	import type { LibraryFilterChip } from "./ResearchLibraryView.svelte";

	interface Props {
		title: string;
		stats: { n: number; label: string }[];
		projects: OrgProjectCard[];
		filters: LibraryFilterChip[];
		week: ResearchRowView[];
		weekTotal: number;
		rows: ResearchRowView[];
		loaded: boolean;
		error?: string | null;
		onseeweek?: () => void;
		onrequest?: () => void;
	}

	let { title, stats, projects, filters, week, weekTotal, rows, loaded, error = null, onseeweek, onrequest }: Props = $props();
</script>

<div class="org" data-org-research>
	<div class="head">
		<h1 class="name">{title}</h1>
		<div class="stats p-sm p-c2">{#each stats as s (s.label)}<span><b>{s.n}</b> {s.label}</span>{/each}</div>
	</div>
	{#if projects.length}
		<div class="cards">
			{#each projects as p (p.id)}
				<a class="card" href={p.href} data-org-project={p.id}>
					<span class="pname"><span class="p-dot-c p-hue{p.hue}"></span><b>{p.name}</b>{#if p.key}<span class="p-mono p-sm p-c3">{p.key}</span>{/if}</span>
					<span class="p-progress"><span style:width="{Math.round(p.share * 100)}%"></span></span>
					<span class="p-sm p-c2">Uses {p.uses} · made {p.made}, shares {p.shared}</span>
				</a>
			{/each}
		</div>
	{/if}
	<div class="filters" role="group" aria-label="Categories">
		{#each filters as f (f.label)}
			<a class="p-filter" class:on={f.on} href={f.href} aria-current={f.on ? "true" : undefined}>{f.label}<span class="p-c3">{f.count}</span></a>
		{/each}
	</div>

	{#if error}
		<div class="p-empty"><div class="p-empty-title">Research could not be read</div><div class="p-empty-text">{error}</div></div>
	{:else if !loaded}
		<div class="p-empty"><div class="p-empty-text">Reading the library…</div></div>
	{:else if !rows.length && !week.length}
		<EmptyState title="No research in the org yet" size="page" icon="library">
			Projects share research here, or move it to org level so every project can use it.
			{#snippet action()}{#if onrequest}<Button variant="primary" icon="telescope" onclick={onrequest}>Research a topic</Button>{/if}{/snippet}
		</EmptyState>
	{:else}
		<div class="cols p-sm p-c3" aria-hidden="true"><span></span><span>Doc</span><span>Depth</span><span>Checked</span><span>Used by</span><span>Versions</span></div>
		{#if week.length}
			<section class="group" data-org-week>
				<div class="ghead">
					<Icon name="share-2" size={16} />
					<h2>Shared this week</h2>
					<span class="p-sm p-c2 note">Projects shared these with all of the org. They stay tagged with the project that made them.</span>
					{#if onseeweek && weekTotal > week.length}<span class="see"><Button size="sm" onclick={onseeweek}>See all {weekTotal}</Button></span>{/if}
				</div>
				{#each week as view (view.row.id)}<ResearchRow {view} columns="org" />{/each}
			</section>
		{/if}
		<section class="group" data-org-all>
			<div class="ghead">
				<Icon name="library" size={16} />
				<h2>All research</h2>
				<span class="p-sm p-c2 note">Projects reference it, on the latest or a version they pinned</span>
			</div>
			{#each rows as view (view.row.id)}<ResearchRow {view} columns="org" />{/each}
		</section>
	{/if}
</div>

<style>
	.org {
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
		color: var(--text);
		font-weight: 600;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--s2);
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 12px;
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line);
		color: var(--text);
		text-decoration: none;
	}
	.card:hover {
		box-shadow: inset 0 0 0 1px var(--line-strong);
		text-decoration: none;
	}
	.pname {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	.pname b {
		font-weight: 500;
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
		grid-template-columns: 22px minmax(0, 1fr) 120px 112px 150px 160px;
		gap: var(--s3);
		padding: 0 var(--s2);
	}
	.group {
		display: flex;
		flex-direction: column;
	}
	.ghead {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s3) 0 var(--s2);
		border-bottom: 1px solid var(--line);
	}
	.ghead h2 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
		white-space: nowrap;
	}
	.note {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.see {
		margin-left: auto;
	}
</style>

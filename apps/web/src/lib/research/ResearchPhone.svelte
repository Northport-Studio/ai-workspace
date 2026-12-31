<script lang="ts">
	/*
	 * The research library on a phone (a page under More, wave 17): the head line, category chips, then the layers as
	 * sections, each doc with its scope chip, category and sources, depth and freshness; Research a topic floats at
	 * the foot. Stateless.
	 */
	import { EmptyState, Icon } from "@yard/shared/ui";
	import DepthBadge from "./DepthBadge.svelte";
	import FreshDot from "./FreshDot.svelte";
	import ScopeChip from "./ScopeChip.svelte";
	import type { LibraryFilterChip, LibraryGroup } from "./ResearchLibraryView.svelte";
	import { agoShort, LAYER_ICON, topOf } from "./research.ts";

	interface Props {
		title: string;
		line: string;
		filters: LibraryFilterChip[];
		groups: LibraryGroup[];
		loaded: boolean;
		error?: string | null;
		onrequest?: () => void;
	}

	let { title, line, filters, groups, loaded, error = null, onrequest }: Props = $props();
</script>

<div class="phone-lib" data-research-phone>
	<div class="top">
		<h1 class="name">{title}</h1>
		<p class="p-sm p-c2 line">{line}</p>
		<div class="chips" role="group" aria-label="Categories">
			{#each filters.slice(0, 6) as f (f.label)}
				<a class="p-filter" class:on={f.on} href={f.href} aria-current={f.on ? "true" : undefined}>{f.label}</a>
			{/each}
		</div>
	</div>
	{#if error}
		<div class="p-empty"><div class="p-empty-title">Research could not be read</div><div class="p-empty-text">{error}</div></div>
	{:else if loaded && !groups.length}
		<EmptyState title="No research yet" size="page" icon="library">Ask an agent to research a first topic; it files the doc here with its sources.</EmptyState>
	{/if}
	{#each groups as g (g.key)}
		<section data-research-group={g.key}>
			<div class="ghead">
				<span class="gname"><Icon name={g.layer ? LAYER_ICON[g.layer] : "folder"} size={16} />{g.label}</span>
				<span class="p-sm p-c3">{g.rows.length}</span>
			</div>
			{#each g.rows as v (v.row.id)}
				<a class="row" href={v.href} data-research-row={v.row.id}>
					<Icon name="book-open" class="p-i doc-i" />
					<span class="main">
						<span class="title">{v.row.title}</span>
						<span class="meta p-sm p-c2"><ScopeChip chip={{ ...v.chip, label: v.chip.label.startsWith("Shared") ? "Shared" : v.chip.label }} /><span class="ell">{topOf(v.row.category)}{#if typeof v.row.sourceCount === "number"}{` · ${v.row.sourceCount} ${v.row.sourceCount === 1 ? "source" : "sources"}`}{/if}</span></span>
					</span>
					<span class="side">
						<DepthBadge layer={v.row.layer} />
						<FreshDot fresh={v.fresh} label={agoShort(v.row.lastCheckedAt ?? v.row.updatedAt)} />
					</span>
				</a>
			{/each}
		</section>
	{/each}
	{#if onrequest}
		<button type="button" class="p-fab" aria-label="Research a topic" onclick={onrequest} data-research-request><Icon name="telescope" class="p-i" /></button>
	{/if}
</div>

<style>
	.phone-lib {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding-bottom: 88px;
	}
	.top {
		padding: var(--s3) var(--s4) var(--s3);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.name {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
	}
	.line {
		margin: 0;
	}
	.chips {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		padding-top: 4px;
	}
	.chips > .p-filter {
		color: var(--text);
		text-decoration: none;
	}
	.chips > .p-filter.on {
		background: var(--accent-soft);
		color: var(--accent-text);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.ghead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--s4) var(--s4) var(--s2);
		border-bottom: 1px solid var(--line);
	}
	.gname {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
	}
	.row {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) auto;
		gap: var(--s3);
		align-items: center;
		padding: 10px var(--s4);
		border-bottom: 1px solid var(--line);
		color: var(--text);
		text-decoration: none;
		min-height: 64px;
	}
	.row :global(.doc-i) {
		color: var(--accent);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 4px;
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
		gap: 6px;
		align-items: center;
		min-width: 0;
	}
	.ell {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.side {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 6px;
	}
	.p-fab {
		position: fixed;
		right: var(--s4);
		bottom: calc(76px + env(safe-area-inset-bottom, 0px));
	}
</style>

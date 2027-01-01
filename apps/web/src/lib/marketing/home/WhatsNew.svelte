<script lang="ts">
	/* "03 · What's new" (O41): the latest entries of docs/changelog.md (lib/site/changelog.ts), filtered by All, New
	   or Fixed, and Subscribe. The filter is the page's; this draws it. */
	import { Icon, Segmented } from "@yard/shared/ui";
	import { CHANGE_FILTERS, type ChangeEntry, type ChangeFilter } from "#lib/site/changelog.ts";
	import { HOME } from "../content.ts";

	interface Props {
		entries: ChangeEntry[];
		/** How many there are in all, for the link to the full list. */
		total: number;
		version: string;
		filter: ChangeFilter;
		onfilter: (filter: ChangeFilter) => void;
	}

	let { entries, total, version, filter, onfilter }: Props = $props();
	const s = HOME.whatsNew;
</script>

<section class="p-site-section lined" id="whats-new" aria-labelledby="whats-new-title">
	<div class="p-site-wrap">
		<div class="p-site-sechead">
			<div><span class="p-site-index">{s.index}</span><h2 class="p-site-h1" id="whats-new-title">{s.title} <span class="soft">{s.soft}</span></h2></div>
			<div class="site-whatsnew-tools">
				<Segmented items={CHANGE_FILTERS.map((f) => ({ value: f.value, label: f.label }))} value={filter} onchange={(value) => onfilter(value as ChangeFilter)} label="Show" role="radio" />
				<a class="p-btn" href={s.subscribe.href}><Icon name="rss" class="p-i" />{s.subscribe.label}</a>
			</div>
		</div>
		<div class="p-site-log" data-changelog>
			{#each entries as entry (entry.area + entry.title)}
				<a class="p-site-log-row" href="/docs">
					<span class="date">{entry.area}</span>
					<span class="ver">{version}</span>
					{#if entry.kind === "fixed"}<span class="p-badge success">Fixed</span>{:else}<span class="p-badge accent">New</span>{/if}
					<span class="ttl">{entry.title}</span>
					<span class="p-chips"></span>
					<Icon name="chevron-right" class="p-i" />
				</a>
			{:else}
				<p class="p-site-body" style:padding="16px 8px">Nothing of this kind in the latest release.</p>
			{/each}
		</div>
		<a class="p-site-more" href="/docs" style:margin-top="20px">All {total} changes in {version}<Icon name="arrow-right" class="p-i" /></a>
	</div>
</section>

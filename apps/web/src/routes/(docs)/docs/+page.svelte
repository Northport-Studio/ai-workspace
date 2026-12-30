<script lang="ts">
	/* The docs hub: search first, the jobs people come for, three ways in, then every topic by goal with all its pages. */
	import { getContext } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import { docHref, docNav, type DocNavSection } from "#lib/docs/docs.ts";
	import { DOCS_SEARCH, type DocsSearch } from "#lib/docs/search.svelte.ts";
	import { POPULAR_TASKS, START_CARDS } from "#lib/docs/topics.ts";
	import { SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";

	const search = getContext<DocsSearch>(DOCS_SEARCH);
	const nav = docNav();
	const mods = nav.find((topic) => topic.id === "mods")!;
	const goals = nav.filter((topic) => !topic.lookup && topic.id !== "mods");
	const lookups = nav.filter((topic) => topic.lookup);

	/** A card shows this many of its pages; the rest are one click further, under "more". */
	const SHOWN = 4;
</script>

<Seo title="Yard docs" description="Learn Yard: projects and agents, context, mods, computers and self-hosting, with the CLI and API reference." path="/docs" schema={[{ "@context": "https://schema.org", "@type": "WebPage", name: "Yard docs", url: `${SITE.url}/docs` }]} />

{#snippet links(topic: DocNavSection, shown: number)}
	<ul class="hub-links">
		{#each topic.pages.slice(0, shown) as page (page.slug)}
			<li><a href={docHref(page.slug)}>{page.title}</a></li>
		{/each}
	</ul>
	{#if topic.pages.length > shown}
		<details class="hub-more">
			<summary>{topic.pages.length - shown} more<Icon name="chevron-down" size={14} class="p-i" /></summary>
			<ul class="hub-links">
				{#each topic.pages.slice(shown) as page (page.slug)}
					<li><a href={docHref(page.slug)}>{page.title}</a></li>
				{/each}
			</ul>
		</details>
	{/if}
{/snippet}

{#snippet heading(topic: DocNavSection)}
	<h3 class="p-h3 hub-topic"><Icon name={topic.icon} size={16} class="p-i" />{topic.label}</h3>
	<p class="p-c2 hub-blurb">{topic.blurb}</p>
{/snippet}

<section class="hub-top" aria-labelledby="docs-hub">
	<div class="p-site-wrap">
		<span class="p-site-kicker"><Icon name="book-open" size={14} class="p-i" />Yard docs</span>
		<h1 id="docs-hub" class="p-site-h1 hub-title">Learn Yard</h1>
		<p class="p-site-lede hub-lede">Start a project with a sentence and end with a change you reviewed. Everything else is optional.</p>
		<button type="button" class="p-site-navsearch hub-search" aria-label="Search the docs" aria-keyshortcuts="Meta+K /" aria-haspopup="dialog" aria-expanded={search.open} data-docs-hub-search onclick={() => search.show()}>
			<Icon name="search" size={16} class="p-i" />Search the docs<kbd class="p-kbd">⌘K</kbd>
		</button>
		<nav aria-labelledby="docs-popular" class="hub-popular" data-docs-popular>
			<h2 id="docs-popular" class="p-c3">Popular</h2>
			{#each POPULAR_TASKS as task (task.slug)}
				<a href={docHref(task.slug)} class="p-btn sm">{task.label}</a>
			{/each}
		</nav>
	</div>
</section>

<div class="p-site-wrap hub-body">
	<ul class="hub-starts" aria-label="Ways in" data-docs-starts>
		{#each START_CARDS as card (card.slug)}
			<li class="p-card hub-card">
				<span class="p-site-index">{card.kicker}</span>
				<h2 class="p-h3">{card.title}</h2>
				<p class="p-c2 hub-grow">{card.text}</p>
				<a href={docHref(card.slug)} class="hub-cta">{card.cta}<Icon name="arrow-right" size={14} class="p-i" /></a>
			</li>
		{/each}
	</ul>

	<section class="hub-section" aria-labelledby="docs-explore">
		<h2 id="docs-explore" class="p-site-h3">Explore by what you want to do</h2>
		<!-- Mods first and across the width: every one of its pages, in three columns from a wide window. -->
		<article class="p-card hub-card hub-mods" data-docs-topic-card="mods">
			<div>{@render heading(mods)}</div>
			{#each [0, 1, 2] as column (column)}
				{@const per = Math.ceil(mods.pages.length / 3)}
				<ul class="hub-links">
					{#each mods.pages.slice(column * per, (column + 1) * per) as page (page.slug)}
						<li><a href={docHref(page.slug)}>{page.title}</a></li>
					{/each}
				</ul>
			{/each}
		</article>
		<div class="hub-grid three">
			{#each goals as topic (topic.id)}
				<article class="p-card hub-card" data-docs-topic-card={topic.id}>
					{@render heading(topic)}
					{@render links(topic, SHOWN)}
				</article>
			{/each}
		</div>
	</section>

	<section class="hub-section" aria-labelledby="docs-lookup">
		<h2 id="docs-lookup" class="p-site-h3">Look something up</h2>
		<div class="hub-grid">
			{#each lookups as topic (topic.id)}
				<article class="p-card hub-card" data-docs-topic-card={topic.id}>
					{@render heading(topic)}
					{@render links(topic, SHOWN)}
				</article>
			{/each}
		</div>
	</section>
</div>

<style>
	.hub-top {
		padding: var(--ss-2) 0 var(--ss-1);
		background: var(--panel);
		box-shadow: inset 0 -1px 0 var(--line);
	}
	.hub-title {
		margin-top: var(--s3);
	}
	.hub-lede {
		max-width: 40em;
		margin-top: var(--s3);
	}
	.hub-search {
		width: 100%;
		max-width: 640px;
		height: 44px;
		margin-top: var(--s5);
		padding: 0 var(--s2) 0 var(--s3);
		background: var(--raised);
		font-size: var(--text-lg);
	}
	.hub-popular {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		margin-top: var(--s4);
	}
	.hub-popular h2 {
		margin: 0 var(--s1) 0 0;
		font-size: var(--text-sm);
		font-weight: var(--w-medium);
	}
	.hub-body {
		padding-top: var(--ss-1);
		padding-bottom: var(--ss-3);
	}
	.hub-starts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--s4);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.hub-card {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s4);
	}
	.hub-grow {
		flex: 1;
		margin: 0;
	}
	.hub-cta {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		margin-top: var(--s2);
		font-weight: var(--w-medium);
	}
	.hub-section {
		margin-top: var(--ss-2);
	}
	.hub-section > h2 {
		margin-bottom: var(--s4);
	}
	.hub-mods {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) repeat(3, minmax(0, 1fr));
		gap: var(--s0) var(--s5);
	}
	.hub-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s4);
		margin-top: var(--s4);
	}
	.hub-grid.three {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.hub-section > .hub-grid:first-of-type:not(.three) {
		margin-top: 0;
	}
	.hub-topic {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.hub-topic :global(.p-i) {
		color: var(--text-2);
	}
	.hub-blurb {
		margin: 0 0 var(--s2);
	}
	.hub-links {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.hub-links a {
		display: flex;
		align-items: center;
		min-height: var(--row-lg);
		font-weight: var(--w-medium);
	}
	.hub-more summary {
		display: inline-flex;
		align-items: center;
		gap: var(--s0);
		min-height: var(--row-lg);
		cursor: pointer;
		list-style: none;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.hub-more summary::-webkit-details-marker {
		display: none;
	}
	.hub-more[open] summary :global(.p-i) {
		transform: rotate(180deg);
	}
	@media (max-width: 999px) {
		.hub-mods {
			grid-template-columns: minmax(0, 1fr);
		}
		.hub-grid.three {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 767px) {
		.hub-starts,
		.hub-grid,
		.hub-grid.three {
			grid-template-columns: minmax(0, 1fr);
		}
		.hub-top {
			padding-top: var(--ss-1);
		}
		.p-site-wrap {
			padding: 0 var(--s4);
		}
	}
</style>

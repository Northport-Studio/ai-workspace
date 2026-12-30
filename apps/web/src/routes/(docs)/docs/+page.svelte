<script lang="ts">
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

	const COLUMN = "mx-auto w-full max-w-[1180px] px-4 md:px-6";
	const H2 = "m-0 mb-5 text-h3 font-bold";
	const CARD = "rounded-(--r-3) border border-line bg-(--panel) p-5";
	const LINK = "flex min-h-9 items-center py-1 text-(length:--text-md)/(--lh) font-medium text-accent-text no-underline hover:underline";
</script>

<Seo title="Yard docs" description="Learn Yard: projects and agents, context, mods, computers and self-hosting, with the CLI and API reference." path="/docs" schema={[{ "@context": "https://schema.org", "@type": "WebPage", name: "Yard docs", url: `${SITE.url}/docs` }]} />

{#snippet links(topic: DocNavSection, shown: number)}
	<ul class="m-0 list-none p-0">
		{#each topic.pages.slice(0, shown) as page (page.slug)}
			<li><a href={docHref(page.slug)} class={LINK}>{page.title}</a></li>
		{/each}
	</ul>
	{#if topic.pages.length > shown}
		<details class="group/more">
			<summary class="flex min-h-9 cursor-pointer list-none items-center gap-1 py-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) hover:text-fg [&::-webkit-details-marker]:hidden">
				{topic.pages.length - shown} more<Icon name="chevron-down" size={14} class="transition-transform duration-150 group-open/more:rotate-180" />
			</summary>
			<ul class="m-0 list-none p-0">
				{#each topic.pages.slice(shown) as page (page.slug)}
					<li><a href={docHref(page.slug)} class={LINK}>{page.title}</a></li>
				{/each}
			</ul>
		</details>
	{/if}
{/snippet}

{#snippet heading(topic: DocNavSection)}
	<h3 class="m-0 flex items-center gap-2 text-reading font-bold"><Icon name={topic.icon} size={18} class="flex-none" />{topic.label}</h3>
	<p class="m-0 mb-3 mt-1.5 text-(length:--text-md)/(--lh) text-(--text-2)">{topic.blurb}</p>
{/snippet}

<!-- The hub: search first, the jobs people come for, three ways in, then every topic by goal with all its pages. -->
<section class="frame-stone border-b border-line bg-bg pb-10 pt-10 md:pb-14 md:pt-16" aria-labelledby="docs-hub">
	<div class={COLUMN}>
		<h1 id="docs-hub" class="m-0 text-h1 font-bold md:text-display">Learn Yard</h1>
		<p class="m-0 mt-3 max-w-[40em] text-reading text-(--text-2)">Start a project with a sentence and end with a change you reviewed. Everything else is optional.</p>
		<button
			type="button"
			class="mt-6 flex h-12 w-full max-w-[640px] items-center gap-3 rounded-(--r-2) border border-line-strong bg-(--panel) px-4 text-left text-reading text-(--text-2) hover:bg-(--hover)"
			aria-label="Search the docs"
			aria-keyshortcuts="/"
			aria-haspopup="dialog"
			aria-expanded={search.open}
			data-docs-hub-search
			onclick={() => search.show()}
		>
			<Icon name="search" size={18} class="flex-none" />
			<span class="min-w-0 flex-1 truncate">Search the docs</span>
			<kbd class="flex-none rounded-(--r-2) border border-line-strong px-1.5 text-(length:--text-sm)/(--lh) max-sm:hidden" aria-hidden="true">/</kbd>
		</button>
		<nav aria-labelledby="docs-popular" class="mt-5 flex flex-wrap items-center gap-x-2 gap-y-2" data-docs-popular>
			<h2 id="docs-popular" class="m-0 mr-1 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)">Popular</h2>
			{#each POPULAR_TASKS as task (task.slug)}
				<a href={docHref(task.slug)} class="inline-flex min-h-9 items-center rounded-(--r-2) border border-line bg-(--panel) px-3 text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:bg-(--hover)">{task.label}</a>
			{/each}
		</nav>
	</div>
</section>

<div class="{COLUMN} pt-10 md:pt-14">
	<ul class="m-0 grid list-none gap-4 p-0 md:grid-cols-3" aria-label="Ways in" data-docs-starts>
		{#each START_CARDS as card (card.slug)}
			<li class="{CARD} flex flex-col gap-1.5">
				<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{card.kicker}</span>
				<h2 class="m-0 text-h3 font-bold">{card.title}</h2>
				<p class="m-0 flex-1 text-(length:--text-md)/(--lh) text-(--text-2)">{card.text}</p>
				<a href={docHref(card.slug)} class="mt-2 font-bold text-accent-text no-underline hover:underline">{card.cta} →</a>
			</li>
		{/each}
	</ul>

	<section class="mt-12 md:mt-16" aria-labelledby="docs-explore">
		<h2 id="docs-explore" class={H2}>Explore by what you want to do</h2>
		<!-- Mods first and across the width: every one of its pages, in three columns from a wide window. -->
		<article class="{CARD} grid gap-x-6 gap-y-1 min-[1000px]:grid-cols-[minmax(0,1.1fr)_repeat(3,minmax(0,1fr))]" data-docs-topic-card="mods">
			<div>{@render heading(mods)}</div>
			{#each [0, 1, 2] as column (column)}
				{@const per = Math.ceil(mods.pages.length / 3)}
				<ul class="m-0 list-none p-0">
					{#each mods.pages.slice(column * per, (column + 1) * per) as page (page.slug)}
						<li><a href={docHref(page.slug)} class={LINK}>{page.title}</a></li>
					{/each}
				</ul>
			{/each}
		</article>
		<div class="mt-4 grid gap-4 md:grid-cols-2 min-[1000px]:grid-cols-3">
			{#each goals as topic (topic.id)}
				<article class={CARD} data-docs-topic-card={topic.id}>
					{@render heading(topic)}
					{@render links(topic, SHOWN)}
				</article>
			{/each}
		</div>
	</section>

	<section class="mt-12 md:mt-16" aria-labelledby="docs-lookup">
		<h2 id="docs-lookup" class={H2}>Look something up</h2>
		<div class="grid gap-4 md:grid-cols-2">
			{#each lookups as topic (topic.id)}
				<article class={CARD} data-docs-topic-card={topic.id}>
					{@render heading(topic)}
					{@render links(topic, SHOWN)}
				</article>
			{/each}
		</div>
	</section>
</div>

<script lang="ts">
	import { SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import type { Snippet } from "svelte";
	import DemoHost from "./DemoHost.svelte";
	import { docHref, updatedDate, type DocHeading, type DocPage } from "./docs.ts";

	interface Props {
		page: DocPage;
		prev?: { slug: string; title: string };
		next?: { slug: string; title: string };
		/** "On this page" in place of the page's own headings, for a page with generated content (the API reference). */
		headings?: DocHeading[];
		/** Generated content after the page's own text. */
		after?: Snippet;
	}

	let { page, prev, next, headings: given, after }: Props = $props();

	const headings = $derived(given ?? page.headings);

	const path = $derived(docHref(page.slug));
	const schema = $derived([
		{
			"@context": "https://schema.org",
			"@type": "TechArticle",
			headline: page.title,
			description: page.description,
			dateModified: page.updated,
			url: `${SITE.url}${path}`,
			publisher: { "@type": "Organization", name: SITE.name, url: SITE.url },
		},
	]);
</script>

<Seo title={page.slug === "index" ? "Yard docs" : `${page.title} · Yard docs`} description={page.description} {path} {schema} />

<!-- The HTML comes from docs/public at build time, rendered without raw HTML (docs.ts). -->
<article>
	<span class="eyebrow">{page.section}</span>
	<h1>{page.title}</h1>
	<p class="meta">Updated {updatedDate(page)}</p>

	{#if headings.length >= 3}
		<nav aria-label="On this page" class="toc">
			<p><strong>On this page</strong></p>
			<ul>
				{#each headings as heading (heading.id)}
					<li class={heading.level === 3 ? "sub" : ""}><a href="#{heading.id}">{heading.text}</a></li>
				{/each}
			</ul>
		</nav>
	{/if}

	{#each page.parts as part, i (i)}
		{#if part.kind === "html"}
			<div class="prose">{@html part.html}</div>
		{:else}
			<DemoHost id={part.id} />
		{/if}
	{/each}
	{@render after?.()}
</article>

{#if prev || next}
	<nav aria-label="More pages" class="pager">
		{#if prev}
			<a href={docHref(prev.slug)} rel="prev"><span>← Previous</span>{prev.title}</a>
		{:else}
			<span></span>
		{/if}
		{#if next}
			<a href={docHref(next.slug)} rel="next" class="next"><span>Next →</span>{next.title}</a>
		{/if}
	</nav>
{/if}

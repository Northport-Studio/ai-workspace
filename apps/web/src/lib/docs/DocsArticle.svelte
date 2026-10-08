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

	/** "Copy" on a code block: its text goes on the clipboard, and the button says so for a moment. */
	async function copy(event: MouseEvent) {
		const button = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-copy]");
		const code = button?.closest(".code-block")?.querySelector("pre")?.innerText;
		if (!button || code === undefined) return;
		try {
			await navigator.clipboard.writeText(code);
			button.textContent = "Copied";
		} catch {
			button.textContent = "Select the text to copy it";
		}
		setTimeout(() => (button.textContent = "Copy"), 1600);
	}
</script>

<Seo title={page.slug === "index" ? "Yard docs" : `${page.title}, Yard docs`} description={page.description} {path} {schema} />

<div class="flex gap-12">
	<!-- The HTML comes from docs/public at build time, rendered without raw HTML (docs.ts). -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<article class="min-w-0 max-w-[72ch] flex-1" onclick={copy}>
		<h1>{page.title}</h1>
		<p class="lead">{page.description}</p>
		<p class="meta">Updated {updatedDate(page)}</p>

		{#if headings.length >= 2}
			<details class="toc-inline xl:hidden">
				<summary>On this page</summary>
				<ul>
					{#each headings as heading, i (i)}
						<li class={heading.level === 3 ? "sub" : ""}><a href="#{heading.id}">{heading.text}</a></li>
					{/each}
				</ul>
			</details>
		{/if}

		{#each page.parts as part, i (i)}
			{#if part.kind === "html"}
				<div class="prose">{@html part.html}</div>
			{:else}
				<DemoHost id={part.id} />
			{/if}
		{/each}
		{@render after?.()}

		{#if prev || next}
			<nav aria-label="More pages" class="pager">
				{#if prev}
					<a href={docHref(prev.slug)} rel="prev"><span>Previous</span>{prev.title}</a>
				{:else}
					<span></span>
				{/if}
				{#if next}
					<a href={docHref(next.slug)} rel="next" class="next"><span>Next</span>{next.title}</a>
				{/if}
			</nav>
		{/if}
	</article>

	{#if headings.length >= 2}
		<aside class="hidden w-[220px] flex-none xl:block">
			<nav aria-label="On this page" class="toc sticky top-24">
				<h2>On this page</h2>
				<ul>
					{#each headings as heading, i (i)}
						<li class={heading.level === 3 ? "sub" : ""}><a href="#{heading.id}">{heading.text}</a></li>
					{/each}
				</ul>
			</nav>
		</aside>
	{/if}
</div>

<style>
	article {
		font-size: 1.125rem;
		line-height: 1.75rem;
	}
	h1 {
		margin: 0 0 12px;
		font-size: 2rem;
		line-height: 2.5rem;
		font-weight: 700;
	}
	.lead {
		margin: 0 0 8px;
		font-size: 1.25rem;
		line-height: 1.875rem;
		color: var(--text-muted);
	}
	.meta {
		margin: 0 0 32px;
		font-size: 0.875rem;
		color: var(--text-muted);
	}
	.toc-inline {
		margin: 0 0 32px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		padding: 0 16px;
	}
	.toc-inline summary {
		display: flex;
		min-height: 44px;
		align-items: center;
		cursor: pointer;
		font-weight: 700;
	}
	.toc-inline ul,
	.toc ul {
		margin: 0 0 12px;
		padding: 0;
		list-style: none;
	}
	.toc-inline li,
	.toc li {
		margin: 0;
		font-size: 1rem;
		line-height: 1.5rem;
	}
	.toc-inline a,
	.toc a {
		display: block;
		padding: 6px 0;
		color: var(--text-muted);
		text-decoration: none;
	}
	.toc-inline a:hover,
	.toc a:hover {
		color: var(--text);
	}
	.toc-inline li.sub,
	.toc li.sub {
		padding-left: 14px;
	}
	.toc h2 {
		margin: 0 0 6px;
		font-size: 0.875rem;
		font-weight: 700;
	}
	.toc li {
		font-size: 0.875rem;
		line-height: 1.25rem;
	}
	:global(.prose h2) {
		margin: 48px 0 12px;
		font-size: 1.5rem;
		line-height: 2rem;
		font-weight: 700;
		scroll-margin-top: 88px;
	}
	:global(.prose h3) {
		margin: 32px 0 8px;
		font-size: 1.25rem;
		line-height: 1.75rem;
		font-weight: 700;
		scroll-margin-top: 88px;
	}
	:global(.prose p) {
		margin: 0 0 16px;
	}
	:global(.prose ul),
	:global(.prose ol) {
		margin: 0 0 16px;
		padding-left: 24px;
	}
	:global(.prose ul) {
		list-style: disc;
	}
	:global(.prose ol) {
		list-style: decimal;
	}
	:global(.prose li) {
		margin-bottom: 8px;
	}
	:global(.prose a) {
		color: var(--accent-text);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	:global(.prose code) {
		font-family: var(--font-mono);
		font-size: 0.875em;
	}
	:global(.prose :not(pre) > code) {
		border: 1px solid var(--line);
		border-radius: var(--radius-control);
		background: var(--bg-subtle);
		padding: 1px 5px;
	}
	:global(.prose .code-block) {
		margin: 0 0 20px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		background: var(--bg-subtle);
	}
	:global(.prose .code-head) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		border-bottom: 1px solid var(--line);
		padding: 4px 6px 4px 16px;
		font-size: 0.875rem;
		line-height: 1.25rem;
		color: var(--text-muted);
	}
	:global(.prose .code-head .copy) {
		min-height: 32px;
		border: 1px solid transparent;
		border-radius: var(--radius-control);
		background: transparent;
		padding: 0 10px;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text);
		cursor: pointer;
	}
	:global(.prose .code-head .copy:hover) {
		background: var(--surface-hover);
	}
	:global(.prose pre) {
		margin: 0;
		overflow-x: auto;
		padding: 14px 16px;
		font-size: 0.875rem;
		line-height: 1.5rem;
		color: var(--text);
	}
	:global(.prose strong) {
		font-weight: 700;
	}
	:global(.prose blockquote.admonition) {
		margin: 0 0 20px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-panel);
		background: var(--surface);
		padding: 14px 18px;
	}
	:global(.prose blockquote.admonition.warning) {
		border-color: var(--warn);
		background: var(--warn-bg);
	}
	:global(.prose blockquote.admonition > p:first-child > strong:first-child) {
		display: block;
	}
	:global(.prose blockquote p:last-child) {
		margin-bottom: 0;
	}
	:global(.prose table) {
		display: block;
		margin: 0 0 20px;
		max-width: 100%;
		overflow-x: auto;
		border-collapse: collapse;
		font-size: 1rem;
		line-height: 1.5rem;
	}
	:global(.prose th),
	:global(.prose td) {
		border-bottom: 1px solid var(--line);
		padding: 10px 16px 10px 0;
		text-align: left;
		vertical-align: top;
	}
	:global(.prose th) {
		font-weight: 700;
	}
	:global(.prose hr) {
		margin: 40px 0;
		border: 0;
		border-top: 1px solid var(--line);
	}
	:global(.demo) {
		margin: 8px 0 24px;
	}
	.pager {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
		margin-top: 56px;
		border-top: 1px solid var(--line);
		padding-top: 24px;
	}
	.pager a {
		display: flex;
		flex-direction: column;
		gap: 2px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		padding: 12px 16px;
		font-size: 1rem;
		font-weight: 700;
		color: var(--text);
		text-decoration: none;
	}
	.pager a:hover {
		background: var(--surface-hover);
	}
	.pager a span {
		font-size: 0.875rem;
		font-weight: 400;
		color: var(--text-muted);
	}
	.pager a.next {
		grid-column: 2;
		text-align: right;
	}
</style>

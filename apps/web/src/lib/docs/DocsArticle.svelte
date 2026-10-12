<script lang="ts">
	import { SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import type { Snippet } from "svelte";
	import DemoHost from "./DemoHost.svelte";
	import "./prose.css";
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

	/** The heading being read: the last one scrolled past the sticky header. "On this page" marks it with an olive line. */
	let reading = $state(0);
	$effect(() => {
		const ids = headings.map((heading) => heading.id);
		const onscroll = () => {
			let at = 0;
			ids.forEach((id, i) => {
				const top = document.getElementById(id)?.getBoundingClientRect().top;
				if (top !== undefined && top < 120) at = i;
			});
			reading = at;
		};
		onscroll();
		addEventListener("scroll", onscroll, { passive: true });
		return () => removeEventListener("scroll", onscroll);
	});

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
						<li class={heading.level === 3 ? "sub" : ""}><a href="#{heading.id}" class:current={i === reading} aria-current={i === reading ? "location" : undefined}>{heading.text}</a></li>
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
	.toc ul {
		border-left: 1px solid var(--line);
	}
	.toc a {
		margin-left: -1px;
		border-left: 2px solid transparent;
		padding-left: 12px;
	}
	.toc li.sub {
		padding-left: 0;
	}
	.toc li.sub a {
		padding-left: 26px;
	}
	.toc a.current {
		border-left-color: var(--accent-text);
		font-weight: 700;
		color: var(--text);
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

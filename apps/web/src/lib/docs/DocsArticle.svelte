<script lang="ts">
	import { SITE } from "#lib/marketing/content.ts";
	import { copyText } from "#lib/format/nav.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import { Icon } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import DemoHost from "./DemoHost.svelte";
	import "./prose.css";
	import { docHref, docPlace, updatedDate, type DocHeading, type DocLink, type DocPage } from "./docs.ts";

	interface Props {
		page: DocPage;
		prev?: DocLink;
		next?: DocLink;
		/** "On this page" in place of the page's own headings, for a page with generated content (the API reference). */
		headings?: DocHeading[];
		/** Generated content after the page's own text. */
		after?: Snippet;
	}

	let { page, prev, next, headings: given, after }: Props = $props();

	const headings = $derived(given ?? page.headings);

	/** The heading being read: the last one scrolled past the sticky header. "On this page" marks it with an olive line. */
	let reading = $state(0); // ui-state: the heading scrolled to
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
		button.textContent = (await copyText(code)) ? "Copied" : "Select the text to copy it";
		setTimeout(() => (button.textContent = "Copy"), 1600);
	}
</script>

<Seo title={page.slug === "index" ? "Yard docs" : `${page.title}, Yard docs`} description={page.description} {path} {schema} />

<div class="flex gap-12">
	<div class="min-w-0 max-w-[72ch] flex-1">
	<!-- Under 1200px "On this page" is a disclosure above the article instead of a column beside it. -->
	{#if headings.length >= 2}
		<details class="toc-inline min-[1200px]:hidden" data-docs-toc-inline>
			<summary>On this page<Icon name="chevron-down" size={18} class="chevron flex-none" /></summary>
			<ul>
				{#each headings as heading, i (i)}
					<li class={heading.level === 3 ? "sub" : ""}><a href="#{heading.id}">{heading.text}</a></li>
				{/each}
			</ul>
		</details>
	{/if}
	<!-- The HTML comes from docs/public at build time, rendered without raw HTML (docs.ts). -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<article onclick={copy}>
		<nav aria-label="Breadcrumb" class="crumb">
			{#if page.slug === "index"}<span aria-current="page">Docs</span>{:else}<a href="/docs">Docs</a> / {docPlace(page)}{/if}
		</nav>
		<h1>{page.title}</h1>
		<p class="lead">{page.description}</p>
		<p class="meta">Updated {updatedDate(page)} · {page.minutes} min read</p>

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
				{#each [["Next", next, "next"], ["Previous", prev, "prev"]] as const as [label, link, rel] (rel)}
					{#if link}
						<a href={docHref(link.slug)} {rel}><span>{label}</span><b>{link.title}</b><span>{link.description}</span></a>
					{/if}
				{/each}
			</nav>
		{/if}
	</article>
	</div>

	{#if headings.length >= 2}
		<aside class="hidden w-[224px] flex-none min-[1200px]:block">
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
	.crumb {
		margin: 0 0 8px;
		font-size: 0.875rem;
		line-height: 1.25rem;
		color: var(--text-muted);
	}
	.crumb a {
		color: var(--text-muted);
		font-weight: 500;
	}
	h1 {
		margin: 0 0 16px;
		font-size: 2rem;
		line-height: 2.5rem;
		font-weight: 700;
	}
	@media (min-width: 640px) {
		h1 {
			font-size: 2.5rem;
			line-height: 3rem;
		}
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
		margin: 0 0 24px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		padding: 0 16px;
		font-size: 1rem;
	}
	.toc-inline summary {
		display: flex;
		min-height: 44px;
		align-items: center;
		justify-content: space-between;
		cursor: pointer;
		font-weight: 700;
		list-style: none;
	}
	.toc-inline summary::-webkit-details-marker {
		display: none;
	}
	.toc-inline[open] :global(.chevron) {
		rotate: 180deg;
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
		margin-top: 48px;
	}
	.pager a {
		display: flex;
		flex-direction: column;
		gap: 2px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		padding: 16px;
		font-size: 1rem;
		line-height: 1.5rem;
		color: var(--text);
		text-decoration: none;
	}
	.pager a:hover {
		background: var(--surface-hover);
	}
	.pager a span {
		color: var(--text-muted);
	}
	.pager a span:first-child {
		font-size: 0.875rem;
	}
	@media (max-width: 639px) {
		.pager {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

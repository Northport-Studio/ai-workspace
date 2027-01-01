<script lang="ts">
	/* A docs page in Pane's docs layout: the article (`.p-site-article`: crumbs, title, lede, meta, body, pager) and
	   "On this page" beside it (`.p-site-toc`, with "Linked to this page" and "Was this helpful?"). Both are cells of the
	   layout's `.p-site-docs` grid. */
	import { getContext, type Snippet } from "svelte";
	import { page as route } from "$app/state";
	import { Icon } from "@yard/shared/ui";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import type { Backlink } from "./backlinks.ts";
	import DemoHost from "./DemoHost.svelte";
	import DocsFeedback from "./DocsFeedback.svelte";
	import { docEditHref, docHref, docPlace, updatedDate, type DocHeading, type DocLink, type DocPage } from "./docs.ts";
	import { DOCS_CHROME, type DocsChrome } from "./feedback.svelte.ts";
	import "./prose.css";
	import { askHref } from "./search.svelte.ts";

	interface Props {
		page: DocPage;
		prev?: DocLink;
		next?: DocLink;
		/** The pages that link here. */
		backlinks?: Backlink[];
		/** "On this page" in place of the page's own headings, for a page with generated content (the API reference). */
		headings?: DocHeading[];
		/** Generated content after the page's own text. */
		after?: Snippet;
	}

	let { page, prev, next, backlinks = [], headings: given, after }: Props = $props();

	const chrome = getContext<DocsChrome | undefined>(DOCS_CHROME);
	const headings = $derived(given ?? page.headings);
	const signInHref = $derived(`/signin?next=${encodeURIComponent(route.url.pathname)}`);

	/** The heading being read: the last one scrolled past the bar. "On this page" marks it. */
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
	const editHref = $derived(docEditHref(page.slug));
	const ask = $derived(askHref(`About the docs page “${page.title}” (${SITE.url}${path}): `, chrome?.signedIn ?? false));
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

	/** "Copy" on a code block puts the text of the tab showing on the clipboard; a tab button shows its tab. */
	async function click(event: MouseEvent) {
		const target = event.target as Element | null;
		const tab = target?.closest<HTMLButtonElement>("[data-code-tab]");
		if (tab) {
			const block = tab.closest("[data-code-tabs]");
			const n = tab.dataset.codeTab;
			block?.querySelectorAll<HTMLButtonElement>("[data-code-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b === tab)));
			block?.querySelectorAll<HTMLElement>("[data-code-pane]").forEach((pane) => (pane.hidden = pane.dataset.codePane !== n));
			return;
		}
		const button = target?.closest<HTMLButtonElement>("[data-copy]");
		const code = button?.closest(".p-site-code")?.querySelector<HTMLElement>("pre:not([hidden])")?.innerText;
		if (!button || code === undefined) return;
		button.textContent = (await copyText(code)) ? "Copied" : "Select the text to copy it";
		setTimeout(() => (button.textContent = "Copy"), 1600);
	}
</script>

<Seo title={page.slug === "index" ? "Yard docs" : `${page.title}, Yard docs`} description={page.description} {path} {schema} />

{#snippet feedback()}
	{#if chrome}
		<DocsFeedback answer={chrome.feedback.answer} status={chrome.feedback.status} {signInHref} onanswer={(answer) => chrome.feedback.send(answer, chrome.signedIn)} />
	{/if}
{/snippet}

{#snippet linked()}
	{#if backlinks.length}
		<span class="p-c3">Linked to this page</span>
		<ul class="docs-backlinks" data-docs-backlinks>
			{#each backlinks as link (link.slug)}
				<li><a href={docHref(link.slug)}><Icon name="file-text" size={14} class="p-i" />{link.title}</a></li>
			{/each}
		</ul>
	{/if}
{/snippet}

<!-- The HTML comes from docs/public at build time, rendered without raw HTML (docs.ts). -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<article class="p-site-article" onclick={click}>
	<nav aria-label="Breadcrumb" class="p-crumbs">
		{#if page.slug === "index"}<span aria-current="page">Docs</span>{:else}<a href="/docs">Docs</a><Icon name="chevron-right" size={12} class="p-i" /><span>{docPlace(page)}</span><Icon name="chevron-right" size={12} class="p-i" /><span aria-current="page">{page.title}</span>{/if}
	</nav>
	<h1>{page.title}</h1>
	<p class="p-site-lede docs-lede">{page.description}</p>
	<div class="p-site-docmeta" data-docs-meta>
		<span>Updated {updatedDate(page)} · {page.minutes} min read</span>
		{#if editHref}
			<span aria-hidden="true">·</span>
			<a href={editHref} target="_blank" rel="noopener noreferrer" class="docs-meta-link" data-docs-edit><Icon name="pencil" size={14} class="p-i" />Edit this page</a>
		{/if}
		<a href={ask} class="p-btn sm ghost" data-docs-ask><Icon name="bot" size={14} class="p-i" />Ask agent</a>
	</div>

	<!-- Under 1200px "On this page" is a disclosure above the body instead of a column beside it. -->
	{#if headings.length >= 2}
		<details class="docs-toc-inline" data-docs-toc-inline>
			<summary>On this page<Icon name="chevron-down" size={16} class="p-i docs-chevron" /></summary>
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
		<nav aria-label="More pages" class="p-site-pager">
			{#if prev}<a href={docHref(prev.slug)} rel="prev"><small>Previous</small>{prev.title}</a>{:else}<span></span>{/if}
			{#if next}<a href={docHref(next.slug)} rel="next" class="next"><small>Next</small>{next.title}</a>{/if}
		</nav>
	{/if}

	<!-- Below 1200px the toc column is gone: what it ends with comes under the article. -->
	<div class="docs-article-foot">
		{@render linked()}
		{@render feedback()}
	</div>
</article>

<aside class="p-site-toc docs-toc" aria-label="On this page">
	{#if headings.length}
		<div class="hd">On this page</div>
		{#each headings as heading, i (i)}
			<a href="#{heading.id}" class:sub={heading.level === 3} class:is-current={i === reading} aria-current={i === reading ? "location" : undefined}>{heading.text}</a>
		{/each}
	{/if}
	<div class="grp">
		{@render linked()}
		{@render feedback()}
	</div>
</aside>

<style>
	.docs-lede {
		margin-bottom: var(--s4);
	}
	.docs-meta-link {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		color: var(--text-2);
	}
	.docs-meta-link:hover {
		color: var(--text);
	}
	.docs-backlinks {
		display: flex;
		flex-direction: column;
		gap: var(--s0);
		margin: 0;
		padding: 0;
		list-style: none;
		align-self: stretch;
	}
	/* The toc's own links are a rail; these are plain rows. */
	.docs-backlinks a {
		display: flex;
		align-items: center;
		gap: var(--s1);
		padding: var(--s-1) 0;
		box-shadow: none;
		color: var(--text-2);
	}
	.docs-backlinks a:hover {
		color: var(--text);
		box-shadow: none;
	}
	.docs-backlinks a :global(.p-i) {
		flex: none;
		color: var(--text-3);
	}
	.docs-toc-inline {
		display: none;
		margin: 0 0 var(--s5);
		border-radius: var(--r-3);
		box-shadow: inset 0 0 0 1px var(--line);
		padding: 0 var(--s3);
		font-size: var(--text-md);
	}
	.docs-toc-inline summary {
		display: flex;
		min-height: var(--row-touch);
		align-items: center;
		justify-content: space-between;
		cursor: pointer;
		font-weight: var(--w-medium);
		list-style: none;
	}
	.docs-toc-inline summary::-webkit-details-marker {
		display: none;
	}
	.docs-toc-inline[open] :global(.docs-chevron) {
		transform: rotate(180deg);
	}
	.docs-toc-inline ul {
		margin: 0 0 var(--s3);
		padding: 0;
		list-style: none;
	}
	.docs-toc-inline li {
		margin: 0;
	}
	.docs-toc-inline li.sub {
		padding-left: var(--s3);
	}
	.docs-toc-inline a {
		display: block;
		padding: var(--s1) 0;
		color: var(--text-2);
	}
	.docs-article-foot {
		display: none;
		flex-direction: column;
		gap: var(--s3);
		margin-top: var(--s6);
		padding-top: var(--s4);
		box-shadow: inset 0 1px 0 var(--line);
	}
	@media (max-width: 1199px) {
		.docs-toc {
			display: none;
		}
		.docs-toc-inline {
			display: block;
		}
		.docs-article-foot {
			display: flex;
		}
	}
	@media (max-width: 639px) {
		.p-site-pager {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

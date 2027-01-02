<script lang="ts">
	/*
	 * A research doc to read: the title with its topic, who updated and reviewed it, the summary, the whole text with its
	 * numbered citations linked to the list below it, the neighbouring concepts as links, and the papers and sources:
	 * who wrote each, and what it shows. Stateless: the page hands in the detail.
	 */
	import type { ResearchSource } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import CategoryChip from "./CategoryChip.svelte";
	import { researchHtml } from "./render.ts";
	import type { NeighbourView } from "./views.ts";

	interface Props {
		title: string;
		category: string;
		/** "Updated 4 days ago by Claude, reviewed by Mira Okafor". */
		byline: string;
		summary: string | null;
		/** Null when the runner is offline. */
		markdown: string | null;
		sources: ResearchSource[];
		/** The detail is not read yet: no text is not "offline". */
		loading?: boolean;
		/** Research the text links to or that links here, and what else is near. */
		linked?: NeighbourView[];
		near?: NeighbourView[];
		/** The category's link in the library. */
		categoryHref?: string;
	}

	let { title, category, byline, summary, markdown, sources, loading = false, linked = [], near = [], categoryHref }: Props = $props();

	const html = $derived(researchHtml(markdown ?? "", sources.length, (id) => linked.find((r) => r.id === id)?.href));
	const KIND_ICON = { web: "globe", paper: "file-text", doc: "book-open", repo: "git-branch", file: "file", other: "link" } as const;
	const host = (url: string | null) => {
		if (!url) return "";
		try {
			return new URL(url).host.replace(/^www\./, "");
		} catch {
			return url;
		}
	};
</script>

{#snippet links(rows: NeighbourView[])}
	<ul>
		{#each rows as r (r.id)}
			<li><a href={r.href}>{r.title}</a>{#if r.summary}<span class="p-sm p-c2 what">{r.summary}</span>{/if}</li>
		{/each}
	</ul>
{/snippet}

<div class="reader" data-research-reader>
	<h1 class="title">{title}</h1>
	<div class="chips">
		<CategoryChip {category} full href={categoryHref} />
		<span class="p-sm p-c2">{byline}</span>
	</div>
	{#if summary}
		<div class="summary" data-research-summary><Icon name="bot" class="p-i" /><p><b>Summary.</b> {summary}</p></div>
	{/if}
	{#if markdown === null && !loading}
		<div class="p-empty"><div class="p-empty-text">The doc's text is on its project's computer, which is offline. The summary and sources are here.</div></div>
	{/if}
	<div class="p-doc-text">{@html html}</div>
	{#if linked.length || near.length}
		<section class="near" data-research-neighbours>
			<h2 class="shead">Related research</h2>
			{@render links(linked.length ? linked : near)}
			{#if linked.length && near.length}
				<h3 class="p-sm p-c2">Also on this topic</h3>
				{@render links(near)}
			{/if}
		</section>
	{/if}
	{#if sources.length}
		<section class="sources" data-research-sources>
			<h2 class="shead">Papers and sources</h2>
			<ol>
				{#each sources as src (src.n)}
					<li id="src-{src.n}" value={src.n}>
						<Icon name={KIND_ICON[src.kind] ?? "link"} size={13} />
						{#if src.url}<a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a>{:else}<span>{src.title}</span>{/if}
						{#if src.note}<span class="note">{src.note}</span>{/if}
						<span class="p-sm p-c3 meta">{[src.by, host(src.url), src.accessedAt ? `read ${src.accessedAt.slice(0, 10)}` : ""].filter(Boolean).join(" · ")}</span>
					</li>
				{/each}
			</ol>
		</section>
	{/if}
</div>

<style>
	.reader {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		width: 100%;
		max-width: 680px;
		margin: 0 auto;
	}
	.title {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
	}
	.chips {
		display: flex;
		align-items: center;
		gap: var(--s2);
		flex-wrap: wrap;
	}
	.summary {
		display: flex;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
		border-radius: var(--r-3);
		background: var(--sunken);
		line-height: 1.6;
	}
	.summary > :global(.p-i) {
		color: var(--accent);
		flex: none;
		margin-top: 3px;
	}
	.summary p {
		margin: 0;
	}
	.shead {
		margin: 0 0 var(--s2);
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.p-doc-text {
		line-height: 1.65;
	}
	.p-doc-text :global(p) {
		margin: 0 0 var(--s2);
	}
	.p-doc-text :global(:is(h1, h2)) {
		margin: var(--s5) 0 var(--s2);
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.p-doc-text :global(:is(h3, h4)) {
		margin: var(--s4) 0 var(--s1);
		font-size: var(--text-md);
		font-weight: 600;
	}
	.p-doc-text > :global(:first-child) {
		margin-top: 0;
	}
	.p-doc-text :global(ul),
	.p-doc-text :global(ol) {
		margin: 0 0 var(--s2);
		padding-left: var(--s5);
		list-style: disc;
	}
	.p-doc-text :global(ol) {
		list-style: decimal;
	}
	.p-doc-text :global(a) {
		color: var(--accent-text);
	}
	.p-doc-text :global(table) {
		width: 100%;
		border-collapse: collapse;
		margin: var(--s2) 0;
		font-size: var(--text-md);
	}
	.p-doc-text :global(th),
	.p-doc-text :global(td) {
		padding: 6px 8px;
		border: 1px solid var(--line);
		text-align: left;
		vertical-align: top;
	}
	.p-doc-text :global(th) {
		background: var(--sunken);
		font-weight: 500;
	}
	.p-doc-text :global(sup.cite) {
		position: static;
		vertical-align: super;
		line-height: 0;
		font-size: var(--text-sm);
		color: var(--accent-text);
	}
	.p-doc-text :global(sup.cite a) {
		color: var(--accent-text);
		text-decoration: none;
		padding: 0 1px;
	}
	.near,
	.sources {
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	.near h3 {
		margin: var(--s3) 0 var(--s2);
		font-weight: 600;
	}
	.near ul {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.what {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.note,
	.meta {
		display: block;
		overflow-wrap: anywhere;
	}
	.near a,
	.sources a {
		color: var(--accent-text);
	}
	.sources ol {
		list-style: decimal;
		margin: 0;
		padding-left: var(--s5);
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.sources li {
		scroll-margin-top: 80px;
	}
	.sources li > :global(svg) {
		display: inline-block;
		color: var(--text-3);
		vertical-align: -2px;
		margin-right: 4px;
	}
	.sources li:target {
		background: var(--accent-soft);
		border-radius: var(--r-2);
	}
</style>

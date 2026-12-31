<script lang="ts">
	/*
	 * A research doc read in its layers (wave 17, design.md "Markdown shape"): the title with its depth, category and
	 * sources, who updated and reviewed it, the summary, then Overview / Details / In depth, each adding sections, with
	 * the numbered citations linked to the sources list at the foot. Stateless: the page hands in the detail.
	 */
	import type { ResearchLayer, ResearchSource } from "@yard/shared/contract";
	import { Icon, Segmented } from "@yard/shared/ui";
	import CategoryChip from "./CategoryChip.svelte";
	import DepthBadge from "./DepthBadge.svelte";
	import { sectionHtml } from "./render.ts";
	import { layerSections, READ_DEPTH_LABEL, READ_DEPTHS, SECTION_BADGE, sectionsAt, type ReadDepth } from "./research.ts";

	interface Props {
		title: string;
		layer: ResearchLayer;
		category: string;
		/** "Updated 4 days ago by Claude, reviewed by Mira Okafor". */
		byline: string;
		summary: string | null;
		/** Null when the runner is offline. */
		markdown: string | null;
		sources: ResearchSource[];
		depth: ReadDepth;
		ondepth: (depth: ReadDepth) => void;
		/** The category's link in the library. */
		categoryHref?: string;
	}

	let { title, layer, category, byline, summary, markdown, sources, depth, ondepth, categoryHref }: Props = $props();

	const sections = $derived(layerSections(markdown ?? ""));
	const shown = $derived(sectionsAt(sections, depth));
	const has = $derived(new Set(sections.map((s) => s.depth)));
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

<div class="reader" data-research-reader={depth}>
	<h1 class="title">{title}</h1>
	<div class="chips">
		<DepthBadge {layer} />
		<CategoryChip {category} href={categoryHref} />
		<span class="p-sm p-c2 n"><Icon name="link" size={13} />{sources.length} {sources.length === 1 ? "source" : "sources"}</span>
	</div>
	<p class="p-sm p-c2 by">{byline}</p>
	{#if summary}
		<div class="summary" data-research-summary><Icon name="bot" class="p-i" /><p><b>Summary.</b> {summary}</p></div>
	{/if}
	<div class="switch">
		<Segmented size="sm" role="tabs" label="Depth" items={READ_DEPTHS.map((d) => ({ value: d, label: READ_DEPTH_LABEL[d] }))} value={depth} onchange={(d) => ondepth(d as ReadDepth)} data-research-depth />
		<span class="p-sm p-c3">Each layer adds detail. Agents read the layer they need.</span>
	</div>
	{#if markdown === null}
		<div class="p-empty"><div class="p-empty-text">The doc's text is on its project's computer, which is offline. The summary and sources are here.</div></div>
	{/if}
	{#each shown as s, i (i)}
		<section class="layer {s.depth}" data-research-section={s.depth}>
			{#if !s.heading && s.depth === "overview"}
				<h2 class="shead">Overview<DepthBadge layer={SECTION_BADGE.overview} /></h2>
			{:else if s.heading}
				<h2 class="shead">{s.heading}{#if READ_DEPTH_LABEL[s.depth] === s.heading || (s.depth === "deep" && /^in.depth/i.test(s.heading))}<DepthBadge layer={SECTION_BADGE[s.depth]} />{/if}</h2>
			{/if}
			<div class="p-doc-text">{@html sectionHtml(s.body, sources.length)}</div>
		</section>
	{/each}
	{#if markdown !== null && READ_DEPTHS.indexOf(depth) < 2 && (has.has("details") || has.has("deep")) && depth !== "deep"}
		<button type="button" class="deeper p-sm" onclick={() => ondepth(READ_DEPTHS[READ_DEPTHS.indexOf(depth) + 1]!)}><Icon name="chevron-down" size={14} />Read {READ_DEPTH_LABEL[READ_DEPTHS[READ_DEPTHS.indexOf(depth) + 1]!]}</button>
	{/if}
	{#if sources.length}
		<section class="sources" data-research-sources>
			<h2 class="shead">Sources</h2>
			<ol>
				{#each sources as src (src.n)}
					<li id="src-{src.n}" value={src.n}>
						<Icon name={KIND_ICON[src.kind] ?? "link"} size={13} />
						{#if src.url}<a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a>{:else}<span>{src.title}</span>{/if}
						<span class="p-sm p-c3">{host(src.url)}{#if src.accessedAt} · read {src.accessedAt.slice(0, 10)}{/if}</span>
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
	.n {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.by {
		margin: 0;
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
	.switch {
		display: flex;
		align-items: center;
		gap: var(--s3);
		flex-wrap: wrap;
	}
	.layer {
		padding-left: var(--s3);
		border-left: 2px solid var(--line);
	}
	.layer.overview {
		border-left-color: var(--accent);
	}
	.shead {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 6px;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.p-doc-text {
		line-height: 1.65;
	}
	.p-doc-text :global(p) {
		margin: 0 0 var(--s2);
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
	.deeper {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
		border: 0;
		background: none;
		color: var(--accent-text);
		cursor: pointer;
		padding: 0;
	}
	.sources ol {
		margin: 0;
		padding-left: var(--s5);
		display: flex;
		flex-direction: column;
		gap: 6px;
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
